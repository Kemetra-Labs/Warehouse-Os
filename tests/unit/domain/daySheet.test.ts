import { describe, expect, it } from 'vitest'
import {
  DAY_GROUPS,
  daySheet,
  piecesOf,
  valueOf,
  type DayInput,
} from '../../../src/domain/daySheet'
import { issueDoc, mov, ts } from '../../helpers/exportFixtures'

const DAY = '2026-10-12'
/** Noon in Cairo on a day of October. */
const noon = (d: number): object => ts(Date.UTC(2026, 9, d, 9))
const on = (d: number, over: Parameters<typeof mov>[0] = {}) =>
  mov({
    businessDate: `2026-10-${String(d).padStart(2, '0')}`,
    postedAt: noon(d),
    priceMinor: 100,
    ...over,
  })
const received = (d: number, id: string, qty: number) =>
  on(d, {
    id: `${id}-L1`,
    qty,
    supplier: 'شركة الأمل',
    docNumber: id,
    source: { kind: 'receipt', id },
  })
const issued = (d: number, qty: number) =>
  on(d, {
    id: `b1-L${d}`,
    type: 'صرف',
    qty,
    reference: 'دفعة 14',
    source: { kind: 'issue', id: 'b1' },
  })
const cancelOf = (m: ReturnType<typeof mov>, d: number) =>
  on(d, {
    id: `rev-${m.id}`,
    type: 'تسوية',
    qty: m.type === 'صرف' ? m.qty : -m.qty,
    source: m.source,
    reverses: m.id,
    reason: 'غلط',
  })
const sheetOf = (movements: ReturnType<typeof mov>[], day = DAY, counts: DayInput['counts'] = []) =>
  daySheet({ movements, issueBatches: [issueDoc()], counts, day })
const quiet = (s: ReturnType<typeof sheetOf>) => DAY_GROUPS.every((g) => s.groups[g].length === 0)
const labels = (docs: readonly { label: string }[]) => docs.map((d) => d.label)

describe('daySheet', () => {
  it('puts each movement of the day in its place, with the balance when the day ended', () => {
    const s = sheetOf([
      received(1, 'r0', 10),
      received(12, 'r1', 5),
      issued(12, 4),
      on(12, { type: 'مرتجع', qty: 1, source: { kind: 'manual', id: 'b1' }, reason: 'رجع' }),
      on(12, { type: 'تسوية', qty: -2, reason: 'كسر' }),
      issued(13, 3),
    ])
    expect(s.groups.received).toEqual([
      expect.objectContaining({ party: 'شركة الأمل', qty: 5, valueMinor: 500, balance: 10 }),
    ])
    expect(s.groups.issued).toEqual([
      expect.objectContaining({ party: 'إيجي فيكس', qty: 4, balance: 10 }),
    ])
    expect(s.groups.returned[0]).toMatchObject({ party: 'إيجي فيكس', qty: 1 })
    expect(piecesOf(s.groups.adjusted)).toBe(-2)
    expect(valueOf(s.groups.adjusted)).toBe(-200)
    expect([s.undone, s.late, s.elsewhere, s.groups.cancelled]).toEqual([[], [], [], []])
  })

  it('counts nowhere what was posted and cancelled on the day, and names it once', () => {
    const [a, b] = [received(12, 'r1', 5), { ...received(12, 'r1', 2), id: 'r1-L2' }]
    const s = sheetOf([a, b, cancelOf(a, 12), cancelOf(b, 12)])
    expect(quiet(s)).toBe(true)
    expect(labels(s.undone)).toEqual(['إذن r1'])
  })

  it('lists the cancel of an older document apart, by the name and the day of what it cancels', () => {
    const old = received(3, 'r0', 5)
    const all = [old, cancelOf(old, 12)]
    expect(sheetOf(all).groups.cancelled).toEqual([
      expect.objectContaining({
        qty: -5,
        balance: 0,
        originalDay: '2026-10-03',
        cancelReason: 'غلط',
        document: { label: 'إذن r0', link: '/receive/r0' },
        party: 'شركة الأمل',
      }),
    ])
    // The older day keeps its line, marked.
    expect(sheetOf(all, '2026-10-03').groups.received).toEqual([
      expect.objectContaining({ qty: 5, balance: 5, cancelledOn: DAY }),
    ])
  })

  it('tells what a sheet printed that day lacks, and what came that day under another date', () => {
    const late = { ...received(12, 'r1', 5), postedAt: noon(14) }
    const back = { ...received(9, 'r2', 5), postedAt: noon(12) }
    const s = sheetOf([late, back])
    expect(labels(s.late)).toEqual(['إذن r1'])
    expect(s.elsewhere).toEqual([expect.objectContaining({ label: 'إذن r2', day: '2026-10-09' })])
    expect(piecesOf(s.groups.received)).toBe(5)
  })

  it('tells of a cancel that arrived late, but not of a late document and its late cancel', () => {
    const [inTime, late] = [received(12, 'r1', 5), { ...received(12, 'r2', 5), postedAt: noon(13) }]
    const s = sheetOf([
      inTime,
      { ...cancelOf(inTime, 12), postedAt: noon(13) },
      late,
      { ...cancelOf(late, 12), postedAt: noon(13) },
    ])
    expect(labels(s.late)).toEqual(['إلغاء إذن r1'])
    expect(quiet(s)).toBe(true)
  })

  it('leaves out the opening balances, and calls nothing unsent or from the workbook late', () => {
    const file = { kind: 'import' as const, id: null }
    const s = sheetOf([
      on(12, { note: 'رصيد افتتاحي', source: file, qty: 7 }),
      on(12, { source: file, qty: 3, postedAt: noon(20) }),
      { ...received(12, 'r1', 5), postedAt: ts(0) },
    ])
    expect(s.groups.received.map((l) => [l.qty, l.balance])).toEqual([
      [3, 15],
      [5, 15],
    ])
    expect(s.late).toEqual([])
  })

  it('tells of an older document that came later and changed a balance on the sheet', () => {
    const older = { ...received(10, 'r2', 5), postedAt: noon(14) }
    const other = {
      ...older,
      id: 'r3-L1',
      itemCode: 'SCR-02',
      source: { ...older.source, id: 'r3' },
    }
    const s = sheetOf([received(1, 'r0', 10), issued(12, 4), older, other])
    expect(s.groups.issued[0]?.balance).toBe(11)
    expect(labels(s.rebalanced)).toEqual(['إذن r2'])
    expect([s.late, s.elsewhere]).toEqual([[], []])
  })

  it('says nothing of an older document that came late together with its cancel', () => {
    const older = { ...received(10, 'r2', 5), postedAt: noon(14) }
    const s = sheetOf([issued(12, 4), older, { ...cancelOf(older, 10), postedAt: noon(14) }])
    expect(s.rebalanced).toEqual([])
  })

  it('goes by the day in Cairo when a document arrives near midnight', () => {
    const at = (iso: string) => ({ ...received(12, 'r1', 5), postedAt: ts(Date.parse(iso)) })
    // Cairo is three hours ahead in October.
    expect(sheetOf([at('2026-10-12T20:59:00Z')]).late).toEqual([])
    expect(sheetOf([at('2026-10-12T21:01:00Z')]).late).toHaveLength(1)
  })

  it('names a settlement by its item, and each return by its own day', () => {
    const broken = (id: string, itemCode: string, qty: number) =>
      on(12, { id, itemCode, qty, type: 'تسوية', reason: 'كسر', postedAt: noon(13) })
    const plain = (docs: readonly { label: string }[]) =>
      labels(docs).map((l) => l.replaceAll('\u200e', ''))
    expect(plain(sheetOf([broken('a', 'SCR-01', -2), broken('b', 'SCR-02', 3)]).late)).toEqual([
      'كسر · صنف SCR-01، الكمية -2',
      'كسر · صنف SCR-02، الكمية +3',
    ])
    const back = (d: number) =>
      on(d, {
        id: `ret-${d}`,
        type: 'مرتجع',
        source: { kind: 'manual', id: 'b1' },
        postedAt: noon(12),
      })
    expect(sheetOf([back(9), back(10)]).elsewhere.map((d) => d.day)).toEqual([
      '2026-10-09',
      '2026-10-10',
    ])
  })

  it('names a settlement with no words of its own by its item alone', () => {
    const bare = on(12, { itemCode: 'SCR-02', qty: 4, postedAt: noon(13) })
    expect(sheetOf([bare]).late[0]?.label.replaceAll('\u200e', '')).toBe('صنف SCR-02، الكمية 4')
  })

  it('keeps the order of posting, and says what an item went out in place of', () => {
    const first = { ...issued(12, 1), id: 'z', substituteFor: { itemCode: 'SCR-09', qty: 1 } }
    const second = { ...issued(12, 2), id: 'a', postedAt: ts(Date.UTC(2026, 9, 12, 10)) }
    expect(sheetOf([second, first]).groups.issued.map((l) => [l.qty, l.substituteFor])).toEqual([
      [1, 'SCR-09'],
      [2, null],
    ])
  })

  it('names a count that matched the book, not one that wrote settlements', () => {
    const count = (id: string, status: 'posted' | 'draft' = 'posted') => ({
      id,
      status,
      businessDate: DAY,
      scope: '',
      lines: [],
      postedAt: noon(12),
      cancelledAt: null,
      cancelReason: null,
    })
    const settled = on(12, { type: 'تسوية', qty: 1, source: { kind: 'count', id: 'c2' } })
    const s = sheetOf([settled], DAY, [count('c1'), count('c2'), count('c3', 'draft')])
    expect(s.matched).toEqual([
      expect.objectContaining({ label: 'جرد المخزن كله · 0 صنف اتعدّ', link: '/count/c1' }),
    ])
    expect(s.late).toEqual([])
    // Nothing moved, so only the count itself can say that it came after the day.
    const after = sheetOf([], DAY, [{ ...count('c1'), postedAt: noon(14) }])
    expect(labels(after.late)).toEqual(['جرد المخزن كله · 0 صنف اتعدّ'])
  })
})
