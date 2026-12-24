import { describe, expect, it } from 'vitest'
import { dailyScope } from '../../../src/domain/count'
import type { CountRow } from '../../../src/domain/entry'
import type { Settlement } from '../../../src/domain/missing'
import { monthEnd, type MonthEndInput } from '../../../src/domain/monthEnd'
import { issueDoc, item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const line = {
  itemCode: 'SCR-01',
  countedQty: 7,
  bookQty: 8,
  bookMoves: 1,
  bookSum: 1,
  priceMinor: 1_000,
  countedAtMs: Date.UTC(2026, 9, 20, 9),
  reason: 'فرق جرد',
}
const count = (id: string, over: Partial<CountRow> = {}): CountRow => ({
  id,
  status: 'posted',
  businessDate: '2026-10-20',
  scope: '',
  lines: [line],
  postedAt: ts(Date.UTC(2026, 9, 20, 10)),
  cancelledAt: null,
  cancelReason: null,
  ...over,
})
const settled = (day: string): Settlement => ({
  id: `s-${day}`,
  receiptId: 'r1',
  itemCode: 'SCR-01',
  supplier: 'شركة الأمل',
  deliveryNo: 'D-77/2',
  kind: 'credit',
  qty: 2,
  day,
  ref: '55',
})
const lent = mov({
  id: 'ln-x-L1',
  type: 'تسوية',
  qty: -4,
  businessDate: '2026-10-15',
  docNumber: '1',
  supplier: 'مستشفى النور',
  source: { kind: 'manual', id: 'ln-x' },
})
const paid = (businessDate: string) =>
  mov({
    ...lent,
    id: 'ln-x-B-p1-1',
    qty: 4,
    businessDate,
    docNumber: '2',
  })

const file = (over: Partial<MonthEndInput> = {}) =>
  monthEnd({
    items: [item('SCR-01'), item('SCR-02')],
    movements: [],
    receipts: [],
    issueBatches: [],
    counts: [],
    settlements: [],
    month: '2026-10',
    today: '2026-11-20',
    ...over,
  })

describe('the month-end file', () => {
  it('keeps a loan paid back after the month, and drops one paid back in it', () => {
    expect(file({ movements: [lent, paid('2026-11-02')] }).loans).toMatchObject([
      { id: 'ln-x', left: 4 },
    ])
    expect(file({ movements: [lent, paid('2026-10-31')] }).loans).toEqual([])
    expect(file({ movements: [lent], month: '2026-09' }).loans).toEqual([])
  })

  it('keeps a missing piece closed after the month, and drops one closed in it', () => {
    const receipts = [receiptDoc()]
    const late = file({ receipts, settlements: [settled('2026-11-01')] })
    expect(late.missing).toMatchObject([{ itemCode: 'SCR-01', remaining: 2 }])
    expect(file({ receipts, settlements: [settled('2026-10-31')] }).missing).toEqual([])
    expect(file({ receipts, month: '2026-09' }).missing).toEqual([])
  })

  it('carries what is still owed from earlier months', () => {
    const november = file({ receipts: [receiptDoc()], movements: [lent], month: '2026-11' })
    expect(november.missing).toHaveLength(1)
    expect(november.loans).toHaveLength(1)
  })

  it('takes the counts of the month, with the short daily ones apart', () => {
    const daily = count('d', { scope: dailyScope(['SCR-01']) })
    const other = count('n', { businessDate: '2026-11-01' })
    const draft = count('o', { status: 'draft' })
    const out = file({ counts: [count('b'), daily, count('a'), other, draft] })
    expect(out.counts.map((c) => c.id)).toEqual(['a', 'b'])
    expect(out.daily).toMatchObject([{ count: { id: 'd' }, line: { itemCode: 'SCR-01' } }])
    expect(out.dailyCounts).toBe(1)
  })

  it('keeps a cancelled count only when it was cancelled after the month', () => {
    const cancelled = (id: string, ms: number) =>
      count(id, { status: 'cancelled', cancelledAt: ts(ms) })
    const out = file({
      counts: [cancelled('in', Date.UTC(2026, 9, 25)), cancelled('after', Date.UTC(2026, 10, 2))],
    })
    expect(out.counts.map((c) => c.id)).toEqual(['after'])
  })

  it('dates a cancel by its reversals, not by when the server got it', () => {
    const own = mov({ id: 'c-1', type: 'تسوية', qty: -1, source: { kind: 'count', id: 'c' } })
    const back = mov({ ...own, id: 'rev-c-1', qty: 1, reverses: 'c-1' })
    const cancelled = count('c', {
      status: 'cancelled',
      cancelledAt: ts(Date.UTC(2026, 10, 1, 9)),
    })
    const on = (businessDate: string) =>
      file({ counts: [cancelled], movements: [own, { ...back, businessDate }] }).counts
    expect(on('2026-10-31')).toEqual([])
    expect(on('2026-11-01')).toHaveLength(1)
  })

  it('keeps what a receipt cancelled after the month was short of, once', () => {
    const cancelled = receiptDoc({
      status: 'cancelled',
      cancelledAt: ts(Date.UTC(2026, 10, 5)),
    })
    expect(file({ receipts: [cancelled] }).missing).toMatchObject([{ remaining: 2 }])
    const copied = file({ receipts: [cancelled, receiptDoc({ id: 'r2' })] })
    expect(copied.missing).toMatchObject([{ receiptId: 'r2', remaining: 2 }])
    expect(copied.twice).toEqual([])
    const inMonth = { ...cancelled, cancelledAt: ts(Date.UTC(2026, 9, 25)) }
    expect(file({ receipts: [inMonth] }).missing).toEqual([])
  })

  it('names the items that two counts settled from one balance', () => {
    const same = { postedAt: ts(Date.UTC(2026, 9, 21)) }
    expect(file({ counts: [count('a', same), count('b', same)] }).settledTwice).toEqual(['SCR-01'])
    expect(file({ counts: [count('a', same)] }).settledTwice).toEqual([])
  })

  it('gives the shortages the balance of the last day, not of now', () => {
    const batch = issueDoc()
    const out = file({
      issueBatches: [batch],
      movements: [
        mov({ qty: 9 }),
        mov({
          type: 'صرف',
          itemCode: 'SCR-02',
          qty: 1,
          source: { kind: 'issue', id: batch.id },
          substituteFor: { itemCode: 'SCR-01' } as never,
        }),
        mov({ qty: 50, businessDate: '2026-11-05' }),
      ],
    })
    expect(out.shortages).toMatchObject([{ item: { code: 'SCR-01' }, balance: 9, substituted: 1 }])
  })

  it('counts the documents of the month still open', () => {
    const out = file({
      receipts: [receiptDoc({ status: 'draft' })],
      issueBatches: [issueDoc({ status: 'draft', businessDate: '2026-11-01' })],
      // Started in September, last counted in October.
      counts: [count('o', { status: 'draft', businessDate: '2026-09-30' })],
    })
    expect(out.drafts).toBe(2)
  })

  it('says when the missing pieces may be counted twice, or were settled twice', () => {
    const receipts = [receiptDoc(), receiptDoc({ id: 'r2' })]
    expect(file({ receipts }).twice).toHaveLength(1)
    const both = [settled('2026-10-20'), settled('2026-10-21')]
    expect(file({ receipts: [receiptDoc()], settlements: both }).oversettled).toBe(true)
    expect(file({ receipts: [receiptDoc()] })).toMatchObject({ twice: [], oversettled: false })
  })
})
