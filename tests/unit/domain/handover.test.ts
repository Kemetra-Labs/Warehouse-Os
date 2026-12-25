import { describe, expect, it } from 'vitest'
import type { CountRow } from '../../../src/domain/entry'
import { handover, type HandoverInput } from '../../../src/domain/handover'
import { issueDoc, item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const at = (day: string): object => ts(Date.parse(`${day}T10:00:00Z`))
const line = (itemCode: string, bookQty: number, countedQty: number) => ({
  itemCode,
  countedQty,
  bookQty,
  bookMoves: 1,
  bookSum: 1,
  priceMinor: 1_000,
  countedAtMs: Date.UTC(2026, 9, 20, 9),
  reason: 'فرق جرد',
})
const count = (id: string, day: string, over: Partial<CountRow> = {}): CountRow => ({
  id,
  status: 'posted',
  businessDate: day,
  scope: '',
  lines: [line('SCR-01', 8, 7)],
  postedAt: at(day),
  cancelledAt: null,
  cancelReason: null,
  ...over,
})
const lent = mov({
  id: 'ln-x-L1',
  type: 'تسوية',
  qty: -4,
  businessDate: '2026-10-15',
  postedAt: at('2026-10-15'),
  docNumber: '1',
  supplier: 'مستشفى النور',
  source: { kind: 'manual', id: 'ln-x' },
})

const file = (over: Partial<HandoverInput> = {}) =>
  handover({
    items: [item('SCR-01', { page: 1 }), item('SCR-02', { page: 2 })],
    movements: [],
    receipts: [],
    issueBatches: [],
    counts: [],
    settlements: [],
    day: '2026-10-25',
    today: '2026-11-20',
    ...over,
  })

describe('the custody handover', () => {
  it('holds the balances of the day, at the prices of the day', () => {
    const bought = (day: string, qty: number, priceMinor: number) =>
      mov({
        qty,
        priceMinor,
        businessDate: day,
        postedAt: at(day),
        source: { kind: 'receipt', id: `r-${day}` },
      })
    const movements = [bought('2026-10-10', 5, 1_000), bought('2026-10-26', 3, 2_000)]
    const then = file({ movements })
    expect(then.held.map((h) => [h.item.code, h.balance, h.valueMinor])).toEqual([
      ['SCR-01', 5, 5_000],
      ['SCR-02', 0, 0],
    ])
    expect([then.pieces, then.valueMinor]).toEqual([5, 5_000])
    expect(file({ movements, day: '2026-11-20' }).valueMinor).toBe(16_000)
  })

  it('leaves out a stopped item unless the book still holds it', () => {
    const items = [
      item('SCR-01', { active: false }),
      item('SCR-02', { active: false }),
      item('SCR-03'),
    ]
    const movements = [
      mov({ itemCode: 'SCR-01', qty: 2 }),
      mov({ itemCode: 'SCR-02', qty: 2 }),
      mov({ itemCode: 'SCR-02', type: 'صرف', qty: 2 }),
    ]
    expect(file({ items, movements }).held.map((h) => h.item.code)).toEqual(['SCR-01', 'SCR-03'])
  })

  it('takes the differences since the last count of the whole store, never netted', () => {
    const f = file({
      counts: [
        count('old', '2026-09-01', { lines: [line('SCR-01', 50, 1)] }),
        count('all', '2026-10-20', { lines: [line('SCR-01', 8, 5), line('SCR-02', 4, 4)] }),
        count('part', '2026-10-22', {
          scope: 'مسامير',
          lines: [{ ...line('SCR-02', 4, 6), countedAtMs: Date.UTC(2026, 9, 21, 9) }],
        }),
        count('later', '2026-10-26'),
      ],
    })
    expect(f.countedFrom).toBe('2026-10-20')

    expect(f.differences.map((d) => d.count.id)).toEqual(['all', 'part'])
    expect(f.shortage).toEqual({ pieces: 3, minor: 3_000 })
    expect(f.surplus).toEqual({ pieces: 2, minor: 2_000 })
    expect(f.held.map((h) => h.countedOn)).toEqual(['2026-10-20', '2026-10-21'])
  })

  it('keeps the difference of an item that a later count of the whole store left out', () => {
    const f = file({
      counts: [
        count('full', '2026-10-01', { lines: [line('SCR-01', 50, 10), line('SCR-02', 4, 4)] }),
        count('partial', '2026-10-20', { lines: [line('SCR-02', 4, 4)] }),
      ],
    })
    expect(f.differences.map((d) => [d.count.id, d.line.itemCode])).toEqual([['full', 'SCR-01']])
    expect(f.shortage.pieces).toBe(40)
  })

  it('tells a difference settled twice as the counts stood on the day', () => {
    const undone = { status: 'cancelled', cancelledAt: at('2026-10-28') } as const
    const a = count('a', '2026-10-20')
    expect(file({ counts: [a, count('b', '2026-10-20', undone)] }).settledTwice).toEqual(['SCR-01'])
    expect(file({ counts: [a, count('b', '2026-10-27')] }).settledTwice).toEqual([])
  })

  it('names a delivery posted twice even when nothing of it was short', () => {
    const lines = receiptDoc().lines.slice(1)
    const f = file({ receipts: [receiptDoc({ lines }), receiptDoc({ id: 'r2', lines })] })
    expect(f.missing).toEqual([])
    expect(f.repeated.map((d) => d.deliveryNo)).toEqual(['D-77/2'])
  })

  it('takes every count when the whole store was never counted', () => {
    const f = file({ counts: [count('a', '2026-08-01', { scope: 'مسامير' })] })
    expect([f.countedFrom, f.counts, f.differences.length]).toEqual([null, 1, 1])
  })

  it('says how many items with a balance were not counted since', () => {
    const movements = [mov({ qty: 7 }), mov({ itemCode: 'SCR-02', qty: 3 })]
    expect(file({ movements }).uncounted).toBe(2)
    expect(file({ movements, counts: [count('all', '2026-10-20')] }).uncounted).toBe(1)
    const older = count('old', '2026-09-01', { lines: [line('SCR-02', 3, 3)] })
    expect(file({ movements, counts: [older, count('all', '2026-10-20')] }).uncounted).toBe(1)
  })

  it('leaves out a cancelled count, but not one cancelled after the day', () => {
    const cancelled = (day: string) =>
      count('c', '2026-10-20', { status: 'cancelled', cancelledAt: at(day) })
    expect(file({ counts: [cancelled('2026-10-21')] }).differences).toEqual([])
    expect(file({ counts: [cancelled('2026-10-30')] }).differences).toHaveLength(1)
  })

  it('keeps a loan and a missing piece that were closed only after the day', () => {
    const paid = (day: string) => mov({ ...lent, id: 'ln-x-B-p1-1', qty: 4, businessDate: day })
    const settled = (day: string) => ({
      id: 's',
      receiptId: 'r1',
      itemCode: 'SCR-01',
      supplier: 'شركة الأمل',
      deliveryNo: 'D-77/2',
      kind: 'credit' as const,
      qty: 2,
      day,
      ref: '55',
    })
    const of = (day: string) =>
      file({ movements: [lent, paid(day)], receipts: [receiptDoc()], settlements: [settled(day)] })
    expect(of('2026-10-30').loans).toMatchObject([{ id: 'ln-x', left: 4 }])
    expect(of('2026-10-30').missing).toMatchObject([{ itemCode: 'SCR-01', remaining: 2 }])
    expect(of('2026-10-25').loans).toEqual([])
    expect(of('2026-10-25').missing).toEqual([])
  })

  it('counts what is not posted yet, and what was posted after the day', () => {
    const f = file({
      receipts: [
        receiptDoc({ id: 'd1', status: 'draft' }),
        receiptDoc({ id: 'd2', status: 'draft', businessDate: '2026-10-26' }),
      ],
      issueBatches: [issueDoc({ status: 'draft' })],
      counts: [count('c', '2026-10-01', { status: 'draft' })],
      movements: [
        mov({ postedAt: at('2026-10-12') }),
        mov({ postedAt: at('2026-10-27') }),
        mov({ postedAt: at('2026-10-27'), source: { kind: 'import', id: null } }),
      ],
    })
    expect(f.drafts).toBe(3)
    expect(f.postedLate).toBe(1)
  })
})
