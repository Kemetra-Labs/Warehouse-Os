import { describe, expect, it } from 'vitest'
import { getDeviceId } from '../../../src/data/deviceId'
import {
  AlreadyImportedError,
  IMPORT_CHUNK,
  ImportWriteError,
  MAX_BATCH_OPS,
  importEntryId,
  planImport,
  runImport,
  type ImportMark,
  type ImportStore,
  type PlannedOp,
  type WriterContext,
} from '../../../src/data/importWriter'
import { entrySchema } from '../../../src/domain/types'
import type { ImportedItem, ImportedMovement } from '../../../src/excel/types'

const ctx: WriterContext = { uid: 'owner-uid', deviceId: 'device-1', fileName: 'book.xlsx' }

function item(n: number): ImportedItem {
  return {
    code: `TST-${String(n).padStart(3, '0')}`,
    page: 1,
    category: 'فئة',
    nameAr: `صنف ${n}`,
    nameEn: '',
    material: '',
    size: '',
    unit: 'قطعة',
    supplier: '',
    gtins: [],
    authorityCode: null,
    priceMinor: 100 + n,
    reorderManual: null,
    active: true,
  }
}

function movement(row: number, itemCode: string): ImportedMovement {
  return {
    id: `imp-r${row}`,
    row,
    type: 'إضافة',
    itemCode,
    qty: 3,
    businessDate: '2026-08-01',
    batchNo: null,
    expiry: null,
    docNumber: null,
    reference: null,
    note: 'رصيد افتتاحي',
    supplier: null,
  }
}

const items = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1))
const moves = (count: number, itemCode = 'TST-001') =>
  Array.from({ length: count }, (_, i) => movement(i + 5, itemCode))

interface FakeOptions {
  readonly mark?: ImportMark | null
  readonly existingItems?: readonly string[]
  readonly existingEntries?: readonly string[]
  readonly failOnCommit?: number
  readonly failOnMark?: boolean
}

function fakeStore(opts: FakeOptions = {}) {
  const events: string[] = []
  const batches: PlannedOp[][] = []
  const store: ImportStore = {
    readImportMark: () => Promise.resolve(opts.mark ?? null),
    existingItemCodes: () => Promise.resolve(new Set(opts.existingItems ?? [])),
    existingEntryIds: () => Promise.resolve(new Set(opts.existingEntries ?? [])),
    commit: (ops) => {
      if (opts.failOnCommit === batches.length + 1) return Promise.reject(new Error('offline'))
      batches.push([...ops])
      events.push('commit')
      return Promise.resolve()
    },
    markImported: () => {
      if (opts.failOnMark) return Promise.reject(new Error('settings denied'))
      events.push('mark')
      return Promise.resolve()
    },
  }
  return { store, events, batches }
}

const plan = (over: Partial<Parameters<typeof planImport>[0]> = {}) =>
  planImport({
    items: items(2),
    movements: [],
    existingItemCodes: new Set(),
    existingEntryIds: new Set(),
    ctx,
    today: '2026-10-12',
    ...over,
  })

describe('planImport', () => {
  it('writes items first, then the movements as import entries of 400, in row order', () => {
    const p = plan({ items: items(97), movements: moves(1000) })
    expect(p.batches[0]?.length).toBe(97)
    expect(p.batches[0]?.every((op) => op.collection === 'items')).toBe(true)
    const entries = p.batches.slice(1).flat()
    expect(entries.map((op) => [op.id, op.movements])).toEqual([
      ['import-001', IMPORT_CHUNK],
      ['import-002', IMPORT_CHUNK],
      ['import-003', 200],
    ])
    expect(entries.every((op) => op.collection === 'entries' && op.stamp === 'postedAt')).toBe(true)
  })

  it('splits a very large item list too', () => {
    expect(plan({ items: items(900) }).batches.map((b) => b.length)).toEqual([
      MAX_BATCH_OPS,
      MAX_BATCH_OPS,
    ])
  })

  it('skips existing items and import entries (resume); chunks are fixed by row order', () => {
    const p = plan({
      items: items(3),
      movements: moves(IMPORT_CHUNK + 4),
      existingItemCodes: new Set(['TST-001', 'TST-002']),
      existingEntryIds: new Set([importEntryId(0)]),
    })
    expect(p).toMatchObject({
      itemsToWrite: 1,
      movementsToWrite: 4,
      itemsSkipped: 2,
      movementsSkipped: IMPORT_CHUNK,
    })
    expect(p.batches.flat().map((op) => op.id)).toEqual(['TST-003', 'import-002'])
  })

  it('plans nothing when everything exists', () => {
    const p = plan({
      movements: moves(2),
      existingItemCodes: new Set(['TST-001', 'TST-002']),
      existingEntryIds: new Set(['import-001']),
    })
    expect(p.batches).toEqual([])
  })

  it('builds an entry the schema accepts, with each movement priced and sourced', () => {
    const p = plan({ movements: [movement(5, 'TST-002')] })
    const op = p.batches.flat().find((o) => o.collection === 'entries')
    const parsed = entrySchema.parse({ ...op?.data, postedAt: {} })
    expect(parsed).toMatchObject({
      kind: 'import',
      businessDate: '2026-10-12',
      createdBy: 'owner-uid',
      deviceId: 'device-1',
    })
    expect(parsed.movements).toEqual([
      expect.objectContaining({
        id: 'imp-r5',
        priceMinor: 102,
        source: { kind: 'import', id: null, row: 5 },
      }),
    ])
    expect(Object.keys(parsed.movements[0] ?? {})).not.toContain('row')
  })

  it('stamps items with updatedAt', () => {
    expect(plan({ items: items(1) }).batches[0]?.[0]).toMatchObject({
      collection: 'items',
      stamp: 'updatedAt',
    })
  })

  it('rejects a movement for an unknown item', () => {
    expect(() => plan({ items: items(1), movements: [movement(5, 'NOP-001')] })).toThrow(
      /Unknown item/,
    )
  })
})

describe('runImport', () => {
  it('writes workbookImport last, with the total movement count', async () => {
    const { store, events, batches } = fakeStore()
    const marks: unknown[] = []
    const wrapped: ImportStore = {
      ...store,
      markImported: (m) => {
        marks.push(m)
        return store.markImported(m)
      },
    }
    const summary = await runImport({
      store: wrapped,
      items: items(97),
      movements: moves(500),
      ctx,
    })
    expect(events.at(-1)).toBe('mark')
    expect(events.filter((e) => e === 'mark')).toHaveLength(1)
    expect(batches.map((b) => b.length)).toEqual([97, 2])
    expect(summary).toMatchObject({ itemsToWrite: 97, movementsToWrite: 500 })
    expect(marks).toEqual([{ movementCount: 500, fileName: 'book.xlsx' }])
  })

  it('reports progress by items and movements', async () => {
    const { store } = fakeStore()
    const seen: number[] = []
    await runImport({
      store,
      items: items(2),
      movements: moves(3),
      ctx,
      onProgress: (p) => seen.push(p.doneOps / p.totalOps),
    })
    expect(seen).toEqual([0, 2 / 5, 1])
  })

  it('refuses when already imported and writes nothing', async () => {
    const { store, events } = fakeStore({ mark: { importedAtMs: 1_700_000_000_000 } })
    const err: unknown = await runImport({
      store,
      items: items(1),
      movements: moves(1),
      ctx,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AlreadyImportedError)
    expect((err as AlreadyImportedError).importedAtMs).toBe(1_700_000_000_000)
    expect(events).toEqual([])
  })

  it('resumes: skips what exists and still marks the import', async () => {
    const { store, batches, events } = fakeStore({
      existingItems: ['TST-001'],
      existingEntries: ['import-001'],
    })
    await runImport({ store, items: items(2), movements: moves(IMPORT_CHUNK + 1), ctx })
    expect(batches.flat().map((o) => o.id)).toEqual(['TST-002', 'import-002'])
    expect(events.at(-1)).toBe('mark')
  })

  it('marks the import even when a previous run already wrote everything', async () => {
    const { store, events } = fakeStore({
      existingItems: ['TST-001'],
      existingEntries: ['import-001'],
    })
    await runImport({ store, items: items(1), movements: moves(1), ctx })
    expect(events).toEqual(['mark'])
  })

  it('leaves workbookImport unset when a batch fails midway', async () => {
    const { store, events, batches } = fakeStore({ failOnCommit: 2 })
    const err: unknown = await runImport({
      store,
      items: items(97),
      movements: moves(900),
      ctx,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ImportWriteError)
    expect((err as ImportWriteError).message).toMatch(/[؀-ۿ]/)
    expect(batches).toHaveLength(1)
    expect(events).not.toContain('mark')
  })

  it('wraps a failed mark write and a failed read', async () => {
    const markFail = fakeStore({ failOnMark: true })
    await expect(
      runImport({ store: markFail.store, items: items(1), movements: moves(1), ctx }),
    ).rejects.toBeInstanceOf(ImportWriteError)

    const { store } = fakeStore()
    const offline: ImportStore = {
      ...store,
      existingItemCodes: () => Promise.reject(new Error('unavailable')),
    }
    await expect(
      runImport({ store: offline, items: items(1), movements: moves(1), ctx }),
    ).rejects.toBeInstanceOf(ImportWriteError)
  })
})

describe('getDeviceId', () => {
  function memoryStorage(): Storage {
    const map = new Map<string, string>()
    return {
      get length() {
        return map.size
      },
      clear: () => map.clear(),
      getItem: (k) => map.get(k) ?? null,
      key: (i) => [...map.keys()][i] ?? null,
      removeItem: (k) => void map.delete(k),
      setItem: (k, v) => void map.set(k, v),
    }
  }

  it('creates an id once and reuses it', () => {
    const storage = memoryStorage()
    let n = 0
    const uuid = () => `id-${(n += 1)}`
    expect(getDeviceId(storage, uuid)).toBe('id-1')
    expect(getDeviceId(storage, uuid)).toBe('id-1')
  })

  it('still returns an id when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    } as unknown as Storage
    expect(getDeviceId(broken, () => 'mem-1').length).toBeGreaterThan(0)
  })

  it('works with no storage at all', () => {
    expect(getDeviceId(null, () => 'mem-2').length).toBeGreaterThan(0)
  })
})
