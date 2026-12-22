import { describe, expect, it } from 'vitest'
import { planCancel } from '../../../src/domain/cancel'
import { newCountDraft } from '../../../src/domain/count'
import {
  cancelEntry,
  countEntry,
  importEntry,
  issueEntry,
  manualEntry,
  pricesInUse,
  project,
  receiptEntry,
  type MovementRow,
  type StoredDraft,
  type StoredEntry,
} from '../../../src/domain/entry'
import { toDraftDoc as issueDraftDoc, toPostBatch as toIssueBatch } from '../../../src/domain/issue'
import { addRequested } from '../../../src/domain/issueEdit'
import { itemBalances } from '../../../src/domain/ledger'
import { toDraftDoc, toPostBatch as toReceiptBatch } from '../../../src/domain/receipt'
import { entrySchema, type Item, type NewEntry } from '../../../src/domain/types'
import { draftOf, priced, stockOf } from '../../helpers/issueFixtures'
import { ITEM_A, ITEM_B, TODAY, draftWith, goodLine } from '../../helpers/receiptFixtures'

const CTX = { uid: 'owner', deviceId: 'dev' }
const at = (ms: number) => ({ toMillis: () => ms })

/** An entry as the server would hold it, posted at `ms`. */
function stored(id: string, entry: NewEntry, ms: number): StoredEntry {
  return { ...entrySchema.parse({ ...entry, postedAt: at(ms) }), id }
}

const ITEMS: Item[] = [ITEM_A, ITEM_B]
const postItems = ITEMS.map((i) => ({ code: i.code, priceMinor: i.priceMinor, gtins: i.gtins }))

function receipt(id: string, price: number, ms: number, businessDate = TODAY): StoredEntry {
  const draft = draftWith(
    [goodLine(1, ITEM_A, { priceMinor: price, countedQty: 2, invoicedQty: 2 })],
    { businessDate, deliveryNo: id },
  )
  const batch = toReceiptBatch(draft, { id, items: postItems, ...CTX })
  return stored(id, receiptEntry(draft, batch, CTX), ms)
}

function cancelOf(target: StoredEntry, ms: number): StoredEntry {
  const movements = target.movements.map((m) => ({ ...m, postedAt: target.postedAt }))
  const outcome = planCancel({
    kind: target.kind === 'issue' ? 'issue' : 'receipt',
    docId: target.id,
    status: 'posted',
    reason: 'غلط',
    today: TODAY,
    ...CTX,
    movements,
    expectedMovements: movements.length,
  })
  if (!outcome.ok) throw new Error(outcome.problem.code)
  const { id, entry } = cancelEntry(target.id, outcome.plan, TODAY, CTX)
  return stored(id, entry, ms)
}

describe('building entries', () => {
  it('carries the count key on a count only, so rules that predate counts take the rest', () => {
    const received = receipt('r', 1000, 1)
    const draft = draftOf({ requested: [] })
    const issue = toIssueBatch(draft, { id: 'i', items: [], ...CTX })
    const [first] = received.movements
    const { id: _id, ...movement } = first!
    const others = [
      receiptEntry(
        draftWith([]),
        toReceiptBatch(draftWith([]), { id: 'r', items: [], ...CTX }),
        CTX,
      ),
      issueEntry(draft, issue, CTX),
      manualEntry('m', movement),
      cancelEntry('r', { reversals: [], reason: 'غلط' }, TODAY, CTX).entry,
      importEntry([], TODAY, CTX),
    ]
    expect(others.map((e) => e.kind)).toEqual(['receipt', 'issue', 'manual', 'cancel', 'import'])
    for (const entry of others) expect(entry).not.toHaveProperty('count')
    expect(countEntry('k', newCountDraft('', TODAY), TODAY, CTX)).toHaveProperty('count')
  })

  it('a receipt entry holds its movements with their ids and the frozen header', () => {
    const e = receipt('r1', 1500, 1)
    expect(e.kind).toBe('receipt')
    expect(e.movements.map((m) => m.id)).toEqual(['r1-L1'])
    expect(e.movements[0]).toMatchObject({ type: 'إضافة', qty: 2, priceMinor: 1500 })
    expect(e.receipt).toMatchObject({ deliveryNo: 'r1', supplier: 'المركز الدولي' })
    expect(e.receipt).not.toHaveProperty('status')
  })

  it('an issue entry snapshots the requested prices and the values', () => {
    const A = priced('SCR-01', 1000)
    const draft = addRequested(draftOf(), A, 2, stockOf([{ code: 'SCR-01', qty: 5 }]))
    const batch = toIssueBatch(draft, { id: 'b1', items: [A], ...CTX })
    const e = issueEntry(draft, batch, CTX)
    expect(e.issue).toMatchObject({
      number: 14,
      requested: [{ itemCode: 'SCR-01', qty: 2, priceMinor: 1000 }],
      issuedValueMinor: 2000,
    })
    expect(e.issue).not.toHaveProperty('status')
    expect(e.movements.map((m) => m.id)).toEqual(['b1-L1'])
  })

  it('a manual entry is one movement under the entry id', () => {
    const e = manualEntry('m1', {
      type: 'مرتجع',
      itemCode: 'AAA-01',
      qty: 1,
      businessDate: TODAY,
      priceMinor: 1250,
      batchNo: null,
      expiry: null,
      docNumber: null,
      reference: null,
      note: null,
      supplier: null,
      source: { kind: 'manual', id: null },
      substituteFor: null,
      reverses: null,
      reason: 'رجع',
      deviceId: 'dev',
      createdBy: 'owner',
    })
    expect(e.movements.map((m) => m.id)).toEqual(['m1'])
    expect(e).toMatchObject({ kind: 'manual', createdBy: 'owner', deviceId: 'dev' })
  })

  it('a cancel entry is cancel-{id}, names its target and carries the reason', () => {
    const r = receipt('r1', 1500, 1)
    const c = cancelOf(r, 2)
    expect(c.id).toBe('cancel-r1')
    expect(c).toMatchObject({ kind: 'cancel', target: 'r1', reason: 'غلط' })
    expect(c.movements.map((m) => m.id)).toEqual(['rev-r1-L1'])
  })
})

describe('project', () => {
  it('flattens movements and stamps each with its entry time (the original one if restored)', () => {
    const r = receipt('r1', 1500, 10)
    const restored = { ...receipt('r2', 1500, 99), originalPostedAt: at(5) }
    const { movements } = project({ items: ITEMS, entries: [r, restored], drafts: [] })
    expect(movements.map((m) => [m.id, (m.postedAt as { toMillis(): number }).toMillis()])).toEqual(
      [
        ['r1-L1', 10],
        ['r2-L1', 5],
      ],
    )
  })

  it('a receipt is posted, then cancelled once its cancel entry exists', () => {
    const r = receipt('r1', 1500, 10)
    const before = project({ items: ITEMS, entries: [r], drafts: [] })
    expect(before.receipts[0]).toMatchObject({ id: 'r1', status: 'posted', cancelReason: null })
    const after = project({ items: ITEMS, entries: [r, cancelOf(r, 20)], drafts: [] })
    expect(after.receipts[0]).toMatchObject({ id: 'r1', status: 'cancelled', cancelReason: 'غلط' })
    expect(itemBalances(after.movements).get(ITEM_A.code)).toBe(0)
  })

  it('shows a draft until an entry with its id exists', () => {
    const draft: StoredDraft = {
      ...toDraftDoc(draftWith([])),
      status: 'draft',
      kind: 'receipt',
      id: 'r1',
    }
    const issueDraft: StoredDraft = {
      ...issueDraftDoc(draftOf()),
      status: 'draft',
      kind: 'issue',
      id: 'b9',
    }
    const none = project({ items: ITEMS, entries: [], drafts: [draft, issueDraft] })
    expect(none.receipts.map((x) => [x.id, x.status])).toEqual([['r1', 'draft']])
    expect(none.issueBatches.map((x) => [x.id, x.status])).toEqual([['b9', 'draft']])
    const done = project({ items: ITEMS, entries: [receipt('r1', 1500, 1)], drafts: [draft] })
    expect(done.receipts.map((x) => [x.id, x.status])).toEqual([['r1', 'posted']])
  })
})

describe('the price in use', () => {
  const priceOf = (entries: StoredEntry[], items: Item[] = ITEMS): number | undefined =>
    project({ items, entries, drafts: [] }).items.find((i) => i.code === ITEM_A.code)?.priceMinor

  it('is the item price when nothing was bought', () => {
    expect(priceOf([])).toBe(1250)
  })

  it('is the latest purchase by business date, then by posting time', () => {
    const older = receipt('r1', 1500, 50, '2026-10-01')
    const newer = receipt('r2', 1700, 10, '2026-10-05')
    expect(priceOf([older, newer])).toBe(1700)
    const sameDayLate = receipt('r3', 1900, 60, '2026-10-05')
    expect(priceOf([older, newer, sameDayLate])).toBe(1900)
  })

  it('falls back by itself when the latest purchase is cancelled', () => {
    const older = receipt('r1', 1500, 10, '2026-10-01')
    const newer = receipt('r2', 1700, 20, '2026-10-05')
    expect(priceOf([older, newer, cancelOf(newer, 30)])).toBe(1500)
    expect(priceOf([newer, cancelOf(newer, 30)])).toBe(1250)
  })

  it('a price set by hand after the latest purchase wins; one set before it loses', () => {
    const bought = receipt('r1', 1500, Date.parse('2026-10-05T10:00:00Z'), '2026-10-05')
    const editedAfter = [
      { ...ITEM_A, priceMinor: 1111, priceSetAt: at(Date.parse('2026-10-06T08:00:00Z')) },
      ITEM_B,
    ]
    expect(priceOf([bought], editedAfter)).toBe(1111)
    const editedBefore = [
      { ...ITEM_A, priceMinor: 1111, priceSetAt: at(Date.parse('2026-10-01T08:00:00Z')) },
      ITEM_B,
    ]
    expect(priceOf([bought], editedBefore)).toBe(1500)
  })

  it('ignores imported movements and returns: only purchases set a price', () => {
    const rows: MovementRow[] = [
      {
        ...receipt('r1', 1500, 10).movements[0]!,
        id: 'imp-r1',
        source: { kind: 'import', id: null },
        priceMinor: 9999,
        postedAt: at(99),
      },
    ]
    expect(pricesInUse(ITEMS, rows).get(ITEM_A.code)).toBe(1250)
  })
})
