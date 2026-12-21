import { describe, expect, it } from 'vitest'
import { MAX_BATCH_OPS, type PlannedOp } from '../../../src/data/importWriter'
import {
  planRestore,
  previewRestore,
  RestoreWriteError,
  runRestore,
  type Existing,
  type RestoreStore,
} from '../../../src/data/restoreWriter'
import { entrySchema } from '../../../src/domain/types'
import type { BackupDraft, BackupEntry, BackupItem } from '../../../src/excel/readBackup'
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

const NONE: Existing = { itemCodes: new Set(), entryIds: new Set(), draftIds: new Set() }

describe('planRestore', () => {
  it('writes items, then entries, then cancels (their targets first), then drafts', () => {
    const plan = planRestore({
      items: [item('SCR-01')],
      entries: [entry('cancel-r1', { kind: 'cancel', target: 'r1' }), entry('r1')],
      drafts: [draft('r9')],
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

  it('keeps when an entry was first posted, authored by the restorer, as the rules allow', () => {
    const plan = planRestore({ items: [], entries: [entry('r1')], drafts: [], existing: NONE, ctx })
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
      existing: {
        itemCodes: new Set(['SCR-01']),
        entryIds: new Set(['r1']),
        draftIds: new Set(['r4']),
      },
      ctx,
    })
    expect(plan).toMatchObject({
      itemsToWrite: 1,
      entriesToWrite: 1,
      movementsToWrite: 1,
      itemsSkipped: 1,
      movementsSkipped: 1,
    })
    expect(plan.batches.flat().map((op) => op.id)).toEqual(['SCR-02', 'r2', 'r3'])
  })

  it('keeps every item batch within the limit', () => {
    const items = Array.from({ length: 1000 }, (_, i) => item(`SCR-${i}`))
    const plan = planRestore({ items, entries: [], drafts: [], existing: NONE, ctx })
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
      }),
    commit: (ops) => {
      if (failOn === written.length + 1) return Promise.reject(new Error('offline'))
      written.push([...ops])
      return Promise.resolve()
    },
  }
  return { store, written }
}

describe('runRestore', () => {
  const backup = { items: [item('SCR-01')], entries: [entry('r1'), entry('r2')], drafts: [] }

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
      store,
      ctx,
    })
    expect(summary).toMatchObject({ itemsToWrite: 1, entriesToWrite: 1, movementsToWrite: 1 })
    expect(written).toEqual([])
  })

  it('wraps a failed read in the restore error', async () => {
    const store: RestoreStore = {
      existing: () => Promise.reject(new Error('unavailable')),
      commit: () => Promise.resolve(),
    }
    await expect(
      previewRestore({ items: [], entries: [], drafts: [], store, ctx }),
    ).rejects.toBeInstanceOf(RestoreWriteError)
  })
})
