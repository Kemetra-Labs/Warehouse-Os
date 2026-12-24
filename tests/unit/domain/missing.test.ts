import { describe, expect, it } from 'vitest'
import type { ReceiptRow } from '../../../src/domain/entry'
import {
  arrivalsFor,
  followShortages,
  orphanedSettlements,
  settlementProblems,
  settlementSchema,
  settlementsOnReceipts,
  type Settlement,
} from '../../../src/domain/missing'
import type { ReceiptLine } from '../../../src/domain/types'

const line = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  n: 1,
  itemCode: 'SCR-01',
  scannedGtin: null,
  authorityCode: null,
  batchNo: null,
  mfgDate: null,
  expiry: null,
  invoicedQty: 10,
  countedQty: 7,
  priceMinor: 1_000,
  prevPriceMinor: 1_000,
  diffReason: null,
  expiredReason: null,
  ...over,
})

const receipt = (id: string, over: Partial<ReceiptRow> = {}): ReceiptRow => ({
  id,
  status: 'posted',
  supplier: 'شركة الأمل',
  deliveryNo: 'D-1',
  invoiceNo: 'INV-1',
  invoiceDate: null,
  supplyRequestNo: null,
  supplyOrderNo: null,
  businessDate: '2026-10-10',
  lines: [line()],
  postedAt: null,
  cancelledAt: null,
  cancelReason: null,
  ...over,
})

const settled = (id: string, over: Partial<Settlement> = {}): Settlement => ({
  id,
  receiptId: 'r1',
  itemCode: 'SCR-01',
  supplier: 'شركة الأمل',
  deliveryNo: 'D-1',
  kind: 'credit',
  qty: 1,
  day: '2026-10-20',
  ref: 'CN-9',
  ...over,
})

describe('followShortages', () => {
  it('lists what the invoice charged and the count did not find, per item of a receipt', () => {
    const r = receipt('r1', {
      lines: [
        line(),
        line({ n: 2, invoicedQty: 2, countedQty: 0, priceMinor: 2_000 }),
        // More than the invoice pays for nothing here.
        line({ n: 3, itemCode: 'PLT-01', invoicedQty: 1, countedQty: 3 }),
      ],
    })
    expect(followShortages([r], [])).toMatchObject([
      { itemCode: 'SCR-01', short: 5, remaining: 5, shortMinor: 7_000, remainingMinor: 7_000 },
    ])
  })

  it('leaves out drafts and cancelled receipts', () => {
    expect(
      followShortages(
        [receipt('a', { status: 'draft' }), receipt('b', { status: 'cancelled' })],
        [],
      ),
    ).toEqual([])
  })

  it('takes off each way of closing, and keeps the value of what remains', () => {
    const came = receipt('r2', {
      deliveryNo: 'D-2',
      businessDate: '2026-10-15',
      lines: [line({ invoicedQty: 0, countedQty: 1 })],
    })
    const [s] = followShortages(
      [receipt('r1'), came],
      [settled('s1'), settled('s2', { kind: 'came', ref: 'r2', day: '2026-10-15' })],
    )
    expect(s).toMatchObject({ short: 3, settled: 2, remaining: 1, remainingMinor: 1_000 })
    expect(s?.settlements.map((w) => w.id)).toEqual(['s2', 's1'])
  })

  it('does not count pieces that came on a receipt cancelled since', () => {
    const [s] = followShortages([receipt('r1')], [settled('s1', { kind: 'came', ref: 'gone' })])
    expect(s).toMatchObject({ settled: 0, remaining: 3 })
    expect(s?.settlements).toMatchObject([{ void: true }])
  })

  it('follows a cancelled receipt to its corrected copy by company and delivery number', () => {
    const copy = receipt('r1b', { supplier: ' شركه الامل ', deliveryNo: 'd-1' })
    const [s] = followShortages([receipt('r1', { status: 'cancelled' }), copy], [settled('s1')])
    expect(s).toMatchObject({ receiptId: 'r1b', settled: 1, remaining: 2 })
  })

  it('does not move a settlement to another receipt while its own stands', () => {
    const rows = followShortages([receipt('r1'), receipt('r9')], [settled('s1')])
    expect(rows.map((s) => [s.receiptId, s.settled])).toEqual([
      ['r1', 1],
      ['r9', 0],
    ])
  })
})

describe('arrivalsFor', () => {
  const shortage = followShortages([receipt('r1')], [])[0]!
  const later = (id: string, over: Partial<ReceiptRow> = {}) =>
    receipt(id, {
      businessDate: '2026-10-15',
      deliveryNo: id,
      lines: [line({ invoicedQty: 2, countedQty: 2 })],
      ...over,
    })

  it('offers later receipts of the company that hold the item, less what closed others', () => {
    const receipts = [
      receipt('r1'),
      receipt('x', { deliveryNo: 'D-9' }),
      later('a'),
      later('other', { supplier: 'غيرها' }),
      later('before', { businessDate: '2026-10-01' }),
      later('used'),
    ]
    const closed = followShortages(receipts, [
      settled('s', { receiptId: 'x', kind: 'came', ref: 'used', qty: 2 }),
    ])
    const rows = arrivalsFor(shortage, receipts, closed)
    expect(rows.filter((a) => a.receiptId !== 'x')).toEqual([
      { receiptId: 'a', day: '2026-10-15', deliveryNo: 'a', free: 2 },
    ])
  })

  it('does not offer another posting of the short paper', () => {
    const receipts = [receipt('r1'), receipt('r1-again')]
    expect(arrivalsFor(shortage, receipts, followShortages(receipts, []))).toEqual([])
  })

  it('does not hold pieces for a settlement that no shortage has', () => {
    const receipts = [receipt('r1'), later('a')]
    const lost = [settled('s', { receiptId: 'gone', deliveryNo: '', kind: 'came', ref: 'a' })]
    const rows = followShortages(receipts, lost)
    expect(orphanedSettlements(rows, lost)).toEqual(lost)
    expect(arrivalsFor(shortage, receipts, rows)).toMatchObject([{ receiptId: 'a', free: 2 }])
  })
})

describe('a receipt that closed more than it holds', () => {
  it('marks every settlement that took from it', () => {
    const came = receipt('r3', {
      deliveryNo: 'D-3',
      businessDate: '2026-10-15',
      lines: [line({ invoicedQty: 0, countedQty: 2 })],
    })
    const rows = followShortages(
      [receipt('r1'), receipt('r2', { deliveryNo: 'D-2' }), came],
      [
        settled('s1', { kind: 'came', ref: 'r3', qty: 2 }),
        settled('s2', { receiptId: 'r2', deliveryNo: 'D-2', kind: 'came', ref: 'r3', qty: 2 }),
      ],
    )
    expect(rows.flatMap((s) => s.settlements.map((w) => w.overdrawn))).toEqual([true, true])
  })
})

describe('settlementProblems', () => {
  const ctx = { today: '2026-12-23', most: 3 }

  it('passes a good one, which the schema takes too', () => {
    expect(settlementProblems(settled('s'), ctx)).toEqual([])
    expect(settlementSchema.safeParse(settled('s')).success).toBe(true)
  })

  it.each([
    [{ qty: 0 }, 'كام قطعة'],
    [{ qty: 4 }, 'آخرها 3'],
    [{ ref: ' ' }, 'إشعار الخصم'],
    [{ kind: 'came' as const, ref: '' }, 'اختار الإذن'],
    [{ kind: 'dropped' as const, ref: '' }, 'السبب'],
    [{ day: '2027-01-01' }, 'المستقبل'],
  ])('refuses %o', (over, said) => {
    expect(settlementProblems(settled('s', over), ctx).join()).toContain(said)
  })
})

it('reads a settlement on its own receipt, and on the corrected copy that took it', () => {
  const receipts = [receipt('r1', { status: 'cancelled' }), receipt('r2')]
  const on = settlementsOnReceipts(receipts, [settled('a'), settled('b', { receiptId: 'r2' })])
  expect(on.map((s) => [s.id, s.receiptId])).toEqual([
    ['a', 'r1'],
    ['b', 'r2'],
    ['a', 'r2'],
  ])
})
