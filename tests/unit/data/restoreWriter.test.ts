import { describe, expect, it } from 'vitest'
import { MAX_BATCH_OPS, type PlannedOp } from '../../../src/data/importWriter'
import {
  planRestore,
  planSettings,
  previewRestore,
  RestoreWriteError,
  runRestore,
  type Existing,
  type ExistingSettings,
  type RestoreStore,
} from '../../../src/data/restoreWriter'
import { entrySchema } from '../../../src/domain/types'
import type {
  BackupDraft,
  BackupEntry,
  BackupItem,
  BackupSettings,
} from '../../../src/excel/readBackup'
import { toDraftDoc } from '../../../src/domain/receipt'
import { draftWith } from '../../helpers/receiptFixtures'

const ctx = { uid: 'owner-uid' }

const item = (code: string, over: Partial<BackupItem> = {}): BackupItem => ({
  code,
  page: 1,
  category: 'مسامير',
  nameAr: `صنف ${code}`,
  nameEn: '',
  material: '',
  size: '',
  unit: 'قطعة',
  supplier: '',
  gtins: [],
  authorityCode: null,
  priceMinor: 1000,
  priceSetAtMs: null,
  reorderManual: null,
  active: true,
  ...over,
})

const move = (id: string) => ({
  id,
  type: 'إضافة' as const,
  itemCode: 'SCR-01',
  qty: 5,
  businessDate: '2026-10-12',
  priceMinor: 1000,
  batchNo: null,
  expiry: null,
  docNumber: null,
  reference: null,
  note: null,
  supplier: null,
  source: { kind: 'receipt' as const, id: 'r1' },
  substituteFor: null,
  reverses: null,
  reason: null,
  deviceId: 'old-device',
  createdBy: 'someone-else',
})

const entry = (id: string, over: Partial<BackupEntry> = {}): BackupEntry => ({
  kind: 'receipt',
  businessDate: '2026-10-12',
  createdBy: 'someone-else',
  deviceId: 'old-device',
  movements: [move(`${id}-L1`)],
  receipt: null,
  issue: null,
  target: null,
  reason: null,
  id,
  postedAtMs: Date.UTC(2026, 9, 12, 9),
  originalPostedAtMs: null,
  ...over,
})

const draft = (id: string): BackupDraft => ({
  ...toDraftDoc(draftWith([])),
  status: 'draft',
  kind: 'receipt',
  id,
})

const NO_SETTINGS: ExistingSettings = { fields: new Set(), exportedIds: new Set() }
const NONE: Existing = {
  itemCodes: new Set(),
  entryIds: new Set(),
  draftIds: new Set(),
  settings: NO_SETTINGS,
}

describe('planRestore', () => {
  it('writes items, then entries, then cancels (their targets first), then drafts', () => {
    const plan = planRestore({
      items: [item('SCR-01')],
      entries: [entry('cancel-r1', { kind: 'cancel', target: 'r1' }), entry('r1')],
      drafts: [draft('r9')],
      settings: null,
      existing: NONE,
      ctx,
    })
    expect(plan.batches.map((b) => b.map((op) => `${op.collection}:${op.id}`))).toEqual([
      ['items:SCR-01'],
      ['entries:r1'],
      ['entries:cancel-r1'],
      ['drafts:r9'],
    ])
  })

  it('puts back the photo of an item that has none, last, and only where photos are taken', () => {
    const photo = (itemCode: string) => ({
      itemCode,
      version: 'v1',
      small: 'data:image/jpeg;base64,x',
    })
    const plan = (photoCodes: ReadonlySet<string> | null) =>
      planRestore({
        items: [item('SCR-01'), item('SCR-02')],
        entries: [],
        drafts: [],
        photos: [photo('SCR-01'), photo('SCR-02'), photo('GONE-01')],
        settings: null,
        existing: { ...NONE, photoCodes },
        ctx,
      })
    const some = plan(new Set(['SCR-02']))
    expect(some.photosToWrite).toBe(1)
    expect(some.batches.at(-1)).toEqual([
      expect.objectContaining({ collection: 'photos', id: 'SCR-01', stamp: 'updatedAt' }),
    ])
    expect(some.photosRefused).toBe(0)
    expect(plan(null)).toMatchObject({ photosToWrite: 0, photosRefused: 3 })
  })

  it('puts back what was on the way, only where orders are taken', () => {
    const order = (itemCode: string) => ({
      itemCode,
      qty: 4,
      orderedOn: '2026-10-01',
      known: ['r1'],
    })
    const plan = (orderCodes: ReadonlySet<string> | null) =>
      planRestore({
        items: [item('SCR-01'), item('SCR-02')],
        entries: [],
        drafts: [],
        orders: [order('SCR-01'), order('SCR-02'), order('GONE-01')],
        settings: null,
        existing: { ...NONE, orderCodes },
        ctx,
      })
    const some = plan(new Set(['SCR-02']))
    expect(some).toMatchObject({ ordersToWrite: 1, ordersRefused: 0 })
    expect(some.batches.at(-1)).toEqual([
      {
        collection: 'orders',
        id: 'SCR-01',
        data: { itemCode: 'SCR-01', qty: 4, orderedOn: '2026-10-01', known: ['r1'] },
        stamp: null,
        movements: 0,
      },
    ])
    expect(plan(null)).toMatchObject({ ordersToWrite: 0, ordersRefused: 3 })
  })

  it('puts back the orders that are over, only where they are taken', () => {
    const over = (id: string) => ({
      id,
      itemCode: id.slice(0, 6),
      qty: 4,
      orderedOn: '2026-10-01',
      known: [],
      closedOn: '2026-10-20',
      gaveUp: false,
    })
    const plan = (pastOrderIds: ReadonlySet<string> | null) =>
      planRestore({
        items: [],
        entries: [],
        drafts: [],
        pastOrders: [over('SCR-01_2026-10-01'), over('SCR-02_2026-10-01')],
        settings: null,
        existing: { ...NONE, pastOrderIds },
        ctx: { uid: 'u' },
      })
    const some = plan(new Set(['SCR-02_2026-10-01']))
    expect(some).toMatchObject({ pastOrdersToWrite: 1, pastOrdersRefused: 0 })
    expect(some.batches.flat().map((op) => [op.collection, op.id])).toEqual([
      ['pastOrders', 'SCR-01_2026-10-01'],
    ])
    expect(plan(null)).toMatchObject({ pastOrdersToWrite: 0, pastOrdersRefused: 2 })
  })

  it('puts back the kits that are not there, only where kits are taken', () => {
    const kit = (id: string) => ({ id, name: id, lines: [{ itemCode: 'SCR-01', qty: 2 }] })
    const plan = (kitIds: ReadonlySet<string> | null) =>
      planRestore({
        items: [],
        entries: [],
        drafts: [],
        kits: [kit('k1'), kit('k2')],
        settings: null,
        existing: { ...NONE, kitIds },
        ctx,
      })
    const some = plan(new Set(['k2']))
    expect(some).toMatchObject({ kitsToWrite: 1, kitsRefused: 0 })
    expect(some.batches.at(-1)).toEqual([
      { collection: 'kits', id: 'k1', data: kit('k1'), stamp: null, movements: 0 },
    ])
    expect(plan(null)).toMatchObject({ kitsToWrite: 0, kitsRefused: 2 })
  })

  it('puts back the settlements that are not there, only where they are taken', () => {
    const closing = (id: string) => ({
      id,
      receiptId: 'r1',
      itemCode: 'SCR-01',
      supplier: 'شركة',
      deliveryNo: 'D-1',
      kind: 'credit' as const,
      qty: 1,
      day: '2026-10-20',
      ref: 'CN-1',
    })
    const plan = (settlementIds: ReadonlySet<string> | null) =>
      planRestore({
        items: [],
        entries: [],
        drafts: [],
        settlements: [closing('s1'), closing('s2')],
        settings: null,
        existing: { ...NONE, settlementIds },
        ctx,
      })
    const some = plan(new Set(['s2']))
    expect(some).toMatchObject({ settlementsToWrite: 1, settlementsRefused: 0 })
    expect(some.batches.at(-1)).toEqual([
      { collection: 'settlements', id: 's1', data: closing('s1'), stamp: null, movements: 0 },
    ])
    expect(plan(null)).toMatchObject({ settlementsToWrite: 0, settlementsRefused: 2 })
  })

  it('puts back the weekly comparisons that are not there, only where they are taken', () => {
    const week = (id: string) => ({ id, day: id, total: 97, matched: 97, moved: 3 })
    const plan = (parityWeekIds: ReadonlySet<string> | null) =>
      planRestore({
        items: [],
        entries: [],
        drafts: [],
        parityWeeks: [week('2026-12-12'), week('2026-12-19')],
        settings: null,
        existing: { ...NONE, parityWeekIds },
        ctx,
      })
    const some = plan(new Set(['2026-12-19']))
    expect(some).toMatchObject({ parityWeeksToWrite: 1, parityWeeksRefused: 0 })
    expect(some.batches.flat().map((op) => [op.collection, op.id])).toEqual([
      ['parityWeeks', '2026-12-12'],
    ])
    expect(plan(null)).toMatchObject({ parityWeeksToWrite: 0, parityWeeksRefused: 2 })
  })

  it('keeps when an entry was first posted, authored by the restorer, as the rules allow', () => {
    const plan = planRestore({
      items: [],
      entries: [entry('r1')],
      drafts: [],
      settings: null,
      existing: NONE,
      ctx,
    })
    const op = plan.batches.flat()[0]!
    expect(op).toMatchObject({ stamp: 'postedAt', movements: 1 })
    expect(op.data).toMatchObject({
      createdBy: 'owner-uid',
      originalPostedAt: new Date(Date.UTC(2026, 9, 12, 9)),
    })
    expect(Object.keys(op.data)).not.toContain('id')
    expect(Object.keys(op.data)).not.toContain('postedAtMs')
    expect(entrySchema.safeParse({ ...op.data, postedAt: {} }).success).toBe(true)
  })

  it('keeps the oldest time for an entry that was itself restored before', () => {
    const plan = planRestore({
      items: [],
      entries: [entry('r1', { originalPostedAtMs: 5 })],
      drafts: [],
      settings: null,
      existing: NONE,
      ctx,
    })
    expect(plan.batches.flat()[0]?.data).toMatchObject({ originalPostedAt: new Date(5) })
  })

  it('puts a hand-set price time back as a date', () => {
    const plan = planRestore({
      items: [item('SCR-01', { priceSetAtMs: 99 })],
      entries: [],
      drafts: [],
      settings: null,
      existing: NONE,
      ctx,
    })
    expect(plan.batches.flat()[0]?.data).toMatchObject({ priceSetAt: new Date(99) })
    expect(Object.keys(plan.batches.flat()[0]?.data ?? {})).not.toContain('priceSetAtMs')
  })

  it('skips what the database holds, and a draft whose document was posted', () => {
    const plan = planRestore({
      items: [item('SCR-01'), item('SCR-02')],
      entries: [entry('r1'), entry('r2')],
      drafts: [draft('r2'), draft('r3'), draft('r4')],
      settings: null,
      existing: {
        itemCodes: new Set(['SCR-01']),
        entryIds: new Set(['r1']),
        draftIds: new Set(['r4']),
        settings: NO_SETTINGS,
      },
      ctx,
    })
    expect(plan).toMatchObject({
      itemsToWrite: 1,
      entriesToWrite: 1,
      movementsToWrite: 1,
      draftsToWrite: 1,
      itemsSkipped: 1,
      movementsSkipped: 1,
    })
    expect(plan.batches.flat().map((op) => op.id)).toEqual(['SCR-02', 'r2', 'r3'])
  })

  it('keeps every item batch within the limit', () => {
    const items = Array.from({ length: 1000 }, (_, i) => item(`SCR-${i}`))
    const plan = planRestore({
      items,
      entries: [],
      drafts: [],
      settings: null,
      existing: NONE,
      ctx,
    })
    expect(plan.batches.every((b) => b.length <= MAX_BATCH_OPS)).toBe(true)
  })
})

function fakeStore(failOn?: number) {
  const written: PlannedOp[][] = []
  const store: RestoreStore = {
    existing: () =>
      Promise.resolve({
        itemCodes: new Set(
          written
            .flat()
            .filter((o) => o.collection === 'items')
            .map((o) => o.id),
        ),
        entryIds: new Set(
          written
            .flat()
            .filter((o) => o.collection === 'entries')
            .map((o) => o.id),
        ),
        draftIds: new Set(),
        settings: NO_SETTINGS,
      }),
    invoicePages: () => Promise.resolve([]),
    signedPages: () => Promise.resolve([]),
    mergeSettings: () => Promise.resolve(),
    commit: (ops) => {
      if (failOn === written.length + 1) return Promise.reject(new Error('offline'))
      written.push([...ops])
      return Promise.resolve()
    },
  }
  return { store, written }
}

describe('runRestore', () => {
  const backup = {
    items: [item('SCR-01')],
    entries: [entry('r1'), entry('r2')],
    drafts: [],
    settings: null,
  }

  it('commits batch by batch and reports progress by items and movements', async () => {
    const { store, written } = fakeStore()
    const seen: number[] = []
    await runRestore({ ...backup, store, ctx, onProgress: (p) => seen.push(p.doneOps) })
    expect(written.flat().map((o) => o.id)).toEqual(['SCR-01', 'r1', 'r2'])
    expect(seen).toEqual([0, 1, 3])
  })

  it('stops with a message that says it can be run again, and a second run skips what landed', async () => {
    const first = fakeStore(2)
    const err: unknown = await runRestore({ ...backup, store: first.store, ctx }).catch(
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(RestoreWriteError)
    expect((err as Error).message).toContain('تاني')
    const again = await runRestore({
      ...backup,
      store: { ...first.store, commit: (ops) => (first.written.push([...ops]), Promise.resolve()) },
      ctx,
    })
    expect(again).toMatchObject({ itemsToWrite: 0, entriesToWrite: 2 })
  })
})

describe('previewRestore', () => {
  it('counts what a restore would write without writing anything', async () => {
    const { store, written } = fakeStore()
    const summary = await previewRestore({
      items: [item('SCR-01')],
      entries: [entry('r1')],
      drafts: [],
      settings: null,
      store,
      ctx,
    })
    expect(summary).toMatchObject({ itemsToWrite: 1, entriesToWrite: 1, movementsToWrite: 1 })
    expect(written).toEqual([])
  })

  it('wraps a failed read in the restore error', async () => {
    const store: RestoreStore = {
      existing: () => Promise.reject(new Error('unavailable')),
      invoicePages: () => Promise.resolve([]),
      signedPages: () => Promise.resolve([]),
      mergeSettings: () => Promise.resolve(),
      commit: () => Promise.resolve(),
    }
    await expect(
      previewRestore({ items: [], entries: [], drafts: [], settings: null, store, ctx }),
    ).rejects.toBeInstanceOf(RestoreWriteError)
  })
})

describe('restoring the settings', () => {
  const IMPORTED_AT = Date.UTC(2026, 9, 12)
  const saved: BackupSettings = {
    coverageMonths: 2,
    defaultReorder: 7,
    lastLedgerExportedIds: ['r1-L1', 'r2-L1'],
    lastLedgerExportAtMs: IMPORTED_AT,
    workbookImport: { importedAtMs: IMPORTED_AT, movementCount: 232, fileName: 'a.xlsx' },
  }

  it('fills an empty database: the import mark and every pasted row come back', () => {
    expect(planSettings(saved, NO_SETTINGS)).toEqual({
      coverageMonths: 2,
      defaultReorder: 7,
      lastLedgerExportAt: new Date(IMPORTED_AT),
      workbookImport: {
        importedAt: new Date(IMPORTED_AT),
        movementCount: 232,
        fileName: 'a.xlsx',
      },
      addExportedIds: ['r1-L1', 'r2-L1'],
    })
  })

  it('never overwrites what the database holds; it only adds missing pasted rows', () => {
    const fields = new Set([
      'coverageMonths',
      'defaultReorder',
      'lastLedgerExportAt',
      'workbookImport',
    ])
    expect(planSettings(saved, { fields, exportedIds: new Set(['r1-L1']) })).toEqual({
      addExportedIds: ['r2-L1'],
    })
    const all = new Set(saved.lastLedgerExportedIds)
    expect(planSettings(saved, { fields, exportedIds: all })).toBeNull()
  })

  it('a backup from before settings were kept plans none', () => {
    expect(planSettings(null, NO_SETTINGS)).toBeNull()
  })

  it('writes the settings before any document', async () => {
    const order: string[] = []
    const store: RestoreStore = {
      existing: () => Promise.resolve(NONE),
      invoicePages: () => Promise.resolve([]),
      signedPages: () => Promise.resolve([]),
      mergeSettings: () => (order.push('settings'), Promise.resolve()),
      commit: (ops) => (order.push(ops[0]?.collection ?? ''), Promise.resolve()),
    }
    await runRestore({
      store,
      ctx,
      items: [item('SCR-01')],
      entries: [entry('r1')],
      drafts: [],
      settings: saved,
    })
    expect(order).toEqual(['settings', 'items', 'entries'])
  })
})
