import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createOutbox, type Outbox } from '../../../src/data/outbox'
import type { EntryPayload, PostDeps } from '../../../src/data/post'
import {
  postCancelEntry,
  postCountEntry,
  postIssueEntry,
  postManualEntry,
  postReceiptEntry,
  postSupplierReturnCancelEntry,
  postSupplierReturnEntry,
} from '../../../src/data/posting'
import { supplierReturns } from '../../../src/domain/supplierReturn'
import { newCountDraft, setCount } from '../../../src/domain/count'
import { addRequested } from '../../../src/domain/issueEdit'
import { draftOf, priced, stockOf } from '../../helpers/issueFixtures'
import { mov } from '../../helpers/exportFixtures'
import { ITEM_A, TODAY, draftWith, goodLine } from '../../helpers/receiptFixtures'

let outbox: Outbox
let sent: EntryPayload[]
let deps: PostDeps

beforeEach(() => {
  outbox = createOutbox({ factory: new IDBFactory(), dbName: 'test-posting' })
  sent = []
  deps = {
    outbox,
    commit: vi.fn((p: EntryPayload) => {
      sent.push(p)
      return Promise.resolve()
    }),
    check: vi.fn(() => Promise.resolve(false)),
  }
})

const AUTHOR = { uid: 'owner', deviceId: 'dev', today: TODAY }
const items = [{ code: ITEM_A.code, priceMinor: ITEM_A.priceMinor, gtins: [] }]

describe('postReceiptEntry', () => {
  it('validates first and queues nothing for a receipt that cannot be posted', async () => {
    const result = await postReceiptEntry(
      { ...AUTHOR, id: 'r1', draft: draftWith([]), items, existing: [] },
      deps,
    )
    expect(result.ok).toBe(false)
    expect(await outbox.list()).toEqual([])
  })

  it('sends one receipt entry, under the draft id, with the barcodes it teaches', async () => {
    const draft = draftWith([goodLine(1, ITEM_A, { scannedGtin: '6221234567891' })])
    const result = await postReceiptEntry({ ...AUTHOR, id: 'r1', draft, items, existing: [] }, deps)
    if (!result.ok) throw new Error('expected ok')
    expect(await result.committed).toBe('acked')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      id: 'r1',
      label: 'استلام إذن 19808953',
      entry: { kind: 'receipt', createdBy: 'owner', deviceId: 'dev' },
      gtinLinks: [{ code: ITEM_A.code, addGtins: ['6221234567891'] }],
    })
    expect(sent[0]?.entry.movements.map((m) => m.id)).toEqual(['r1-L1'])
  })
})

describe('postIssueEntry', () => {
  const A = priced('SCR-01', 1000)
  const stock = stockOf([{ code: 'SCR-01', qty: 5 }])

  it('sends one issue entry with the snapshot', async () => {
    const draft = addRequested(draftOf(), A, 2, stock)
    const result = await postIssueEntry({ ...AUTHOR, id: 'b1', draft, items: [A], stock }, deps)
    if (!result.ok) throw new Error('expected ok')
    await result.committed
    expect(sent[0]).toMatchObject({
      id: 'b1',
      label: 'دفعة صرف 14',
      entry: { kind: 'issue', issue: { issuedValueMinor: 2000 } },
    })
  })

  it('returns the problems and queues nothing for an empty batch', async () => {
    const result = await postIssueEntry(
      { ...AUTHOR, id: 'b1', draft: draftOf(), items: [A], stock },
      deps,
    )
    expect(result.ok).toBe(false)
    expect(sent).toEqual([])
  })
})

describe('postCountEntry', () => {
  const open = newCountDraft('مسامير', TODAY)

  it('posts a count, even one that found no difference', async () => {
    const moment = { bookQty: 4, bookMoves: 1, bookSum: 1, priceMinor: 100, nowMs: 1 }
    const draft = setCount(open, 'SCR-01', 4, moment)
    const result = await postCountEntry({ ...AUTHOR, id: 'k1', draft }, deps)
    if (!result.ok) throw new Error('expected ok')
    await result.committed
    expect(sent[0]).toMatchObject({
      id: 'k1',
      label: 'جرد مسامير',
      entry: { kind: 'count', movements: [], count: { scope: 'مسامير' } },
    })
  })

  it('refuses a count with nothing counted', async () => {
    const result = await postCountEntry({ ...AUTHOR, id: 'k1', draft: open }, deps)
    expect(result.ok).toBe(false)
    expect(sent).toEqual([])
  })
})

describe('postCancelEntry', () => {
  const movement = {
    id: 'r1-L1',
    type: 'إضافة' as const,
    itemCode: ITEM_A.code,
    qty: 4,
    priceMinor: 1250,
    batchNo: 'B1',
    expiry: null,
    source: { kind: 'receipt' as const, id: 'r1' },
    reverses: null,
  }
  const request = {
    ...AUTHOR,
    kind: 'receipt' as const,
    docId: 'r1',
    status: 'posted' as const,
    reason: 'غلط',
    movements: [movement],
    expectedMovements: 1,
    label: 'إذن 19808953',
  }

  it('sends cancel-{id} with one reversal per movement', async () => {
    const result = await postCancelEntry(request, deps)
    if (!result.ok) throw new Error('expected ok')
    await result.committed
    expect(sent[0]).toMatchObject({
      id: 'cancel-r1',
      label: 'إلغاء إذن 19808953',
      entry: { kind: 'cancel', target: 'r1', reason: 'غلط' },
    })
    expect(sent[0]?.entry.movements.map((m) => [m.id, m.qty])).toEqual([['rev-r1-L1', -4]])
  })

  it('refuses a document that is not posted', async () => {
    const result = await postCancelEntry({ ...request, status: 'cancelled' }, deps)
    expect(result).toMatchObject({ ok: false, problem: { code: 'not-posted' } })
    expect(sent).toEqual([])
  })
})

describe('postManualEntry', () => {
  const form = {
    kind: 'return' as const,
    itemCode: 'SCR-01',
    qty: 2,
    batchNo: null,
    expiry: null,
    priceMinor: 1000,
    reason: 'رجع',
    businessDate: TODAY,
  }

  it('sends one movement under the id the screen made', async () => {
    const result = await postManualEntry({ ...AUTHOR, id: 'u-1', form }, deps)
    if (!result.ok) throw new Error('expected ok')
    await result.committed
    expect(sent[0]?.entry).toMatchObject({ kind: 'manual', businessDate: TODAY })
    expect(sent[0]?.entry.movements.map((m) => [m.id, m.type, m.qty])).toEqual([
      ['u-1', 'مرتجع', 2],
    ])
  })

  it('refuses an invalid form', async () => {
    const result = await postManualEntry(
      { ...AUTHOR, id: 'u-1', form: { ...form, reason: '' } },
      deps,
    )
    expect(result.ok).toBe(false)
  })
})

describe('a return to a company', () => {
  const permit = {
    id: 'sr-a',
    number: 1,
    supplier: 'شركة',
    reason: 'تالف',
    businessDate: TODAY,
    lines: [
      { itemCode: 'SCR-01', qty: 2, batchNo: null, expiry: null, priceMinor: 100 },
      { itemCode: 'SCR-02', qty: 1, batchNo: null, expiry: null, priceMinor: 100 },
    ],
  }
  const stock = ['SCR-01', 'SCR-02'].map((itemCode, i) =>
    mov({ id: `in-${i}`, itemCode, qty: 2 - i }),
  )

  it('sends one manual entry per line, and nothing for a permit that cannot go', async () => {
    const refused = await postSupplierReturnEntry({ ...AUTHOR, permit, movements: [] }, deps)
    expect(refused.ok).toBe(false)
    expect(sent).toEqual([])
    const result = await postSupplierReturnEntry({ ...AUTHOR, permit, movements: stock }, deps)
    if (!result.ok) throw new Error('expected ok')
    expect(await result.committed).toBe('acked')
    expect(sent.map((p) => [p.id, p.entry.kind, p.entry.movements.length])).toEqual([
      ['sr-a-L1', 'manual', 1],
      ['sr-a-L2', 'manual', 1],
    ])
  })

  it('can be sent again after only its first line was written', async () => {
    await postSupplierReturnEntry({ ...AUTHOR, permit, movements: stock }, deps)
    const half = sent[0]!.entry.movements.map((m) => ({ ...m, postedAt: {} }))
    const again = { ...AUTHOR, permit, movements: [...stock, ...half] }
    expect((await postSupplierReturnEntry(again, deps)).ok).toBe(true)
  })

  it('cancels with a reason, one reversal per line', async () => {
    await postSupplierReturnEntry({ ...AUTHOR, permit, movements: stock }, deps)
    const movements = sent.flatMap((p) => p.entry.movements.map((m) => ({ ...m, postedAt: {} })))
    const [read] = supplierReturns(movements)
    const input = { ...AUTHOR, permit: read!, movements }
    expect((await postSupplierReturnCancelEntry({ ...input, reason: ' ' }, deps)).ok).toBe(false)
    sent = []
    const result = await postSupplierReturnCancelEntry({ ...input, reason: 'غلط' }, deps)
    expect(result.ok).toBe(true)
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect(sent.map((p) => p.id)).toEqual(['rev-sr-a-L1', 'rev-sr-a-L2'])
  })
})
