import { describe, expect, it } from 'vitest'
import { journalStart, monthsBetween, stagnantItems } from '../../../src/domain/stagnant'
import { item, mov } from '../../helpers/exportFixtures'

type Row = ReturnType<typeof mov>
const came = (businessDate: string, qty = 5, over: Partial<Row> = {}): Row =>
  mov({ businessDate, qty, supplier: 'شركة الأمل', source: { kind: 'receipt', id: 'r' }, ...over })
const went = (businessDate: string, qty = 1, id = 'b'): Row =>
  mov({ type: 'صرف', businessDate, qty, source: { kind: 'issue', id } })
const back = (businessDate: string, qty: number, id = 'b'): Row =>
  mov({ type: 'مرتجع', businessDate, qty, source: { kind: 'manual', id } })
const run = (movements: Row[], atLeast = 6, balance = 4) =>
  stagnantItems({
    rows: [{ item: item('SCR-01', { active: false }), balance }],
    movements,
    today: '2026-12-22',
    atLeast,
  })

describe('stagnantItems', () => {
  it('waits since the last issue, even if more came on top', () => {
    expect(run([came('2026-01-01'), went('2026-03-10'), came('2026-12-01')])).toMatchObject([
      {
        since: '2026-03-10',
        lastIssued: '2026-03-10',
        lastReceived: '2026-12-01',
        supplier: 'شركة الأمل',
        months: 9,
        valueMinor: 4 * 12_550,
      },
    ])
  })

  it('waits since it came when it never left', () => {
    expect(run([came('2026-01-01')])).toMatchObject([{ since: '2026-01-01', lastIssued: null }])
  })

  it('starts again when an empty shelf is filled', () => {
    const emptied = [came('2025-01-01', 1), went('2025-02-01')]
    expect(run([...emptied, came('2026-11-01')])).toEqual([])
    expect(run([...emptied, came('2026-05-01')])).toMatchObject([
      { since: '2026-05-01', lastIssued: '2025-02-01' },
    ])
  })

  it('does not count an issue that came back whole, only one that came back in part', () => {
    const all = [came('2026-01-01'), went('2026-02-01', 1, 'a'), went('2026-11-01', 2)]
    expect(run([...all, back('2026-11-02', 2)])[0]?.lastIssued).toBe('2026-02-01')
    expect(run([...all, back('2026-11-02', 1)])).toEqual([])
  })

  it('keeps waiting when the whole stock went out and came back', () => {
    const all = [came('2026-01-01', 2), went('2026-11-01', 1), went('2026-11-01', 1)]
    const returned = [back('2026-11-20', 1), back('2026-11-21', 1)]
    expect(run([...returned, ...all], 6, 2)).toMatchObject([{ since: '2026-01-01', months: 11 }])
  })

  it('counts each line and each old issue on its own', () => {
    const lines = [came('2026-01-01'), went('2026-11-01', 1), went('2026-11-01', 1)]
    expect(run([...lines, back('2026-11-02', 1)])).toEqual([])
    const old = { type: 'صرف', qty: 1, source: { kind: 'import', id: null } } as const
    const loose = mov({ type: 'مرتجع', qty: 5, businessDate: '2026-11-02' })
    const issued = mov({ ...old, businessDate: '2026-04-01' })
    const [row] = run([came('2026-01-01'), issued, loose], 6)
    expect(row?.lastIssued).toBe('2026-04-01')
  })

  it('reads the workbook: opening stock, its purchases, and what a count found missing', () => {
    const source = { kind: 'import', id: null } as const
    const opening = mov({ businessDate: '2026-03-01', note: 'رصيد افتتاحي ', source })
    const loss = mov({
      type: 'صرف',
      qty: 1,
      businessDate: '2026-11-01',
      note: 'تسوية عجز الجرد',
      source,
    })
    expect(run([opening, loss])).toMatchObject([
      {
        since: '2026-03-01',
        lastIssued: null,
        lastReceived: null,
        supplier: 'مورد',
        atLeast: true,
      },
    ])
    const bought = mov({ businessDate: '2026-04-01', supplier: 'شركة قديمة', source })
    expect(run([opening, bought])).toMatchObject([
      { lastReceived: '2026-04-01', supplier: 'شركة قديمة' },
    ])
    expect(run([came('2026-01-01')])[0]?.atLeast).toBe(false)
  })

  it('does not take a settlement for a delivery, but takes an unrecorded issue for an issue', () => {
    const count = (businessDate: string, qty: number, reason: string) =>
      mov({ type: 'تسوية', businessDate, qty, reason, source: { kind: 'count', id: 'c' } })
    const wrong = [count('2026-11-01', -5, 'غلط'), count('2026-11-03', 5, 'غلط')]
    expect(run([came('2026-01-01'), ...wrong])).toMatchObject([{ since: '2026-01-01' }])
    const sameDay = [...wrong, went('2026-11-03'), back('2026-11-04', 1)]
    expect(run([came('2026-01-01'), ...sameDay])).toMatchObject([{ since: '2026-01-01' }])
    expect(run([came('2026-01-01'), count('2026-11-01', -1, 'اتصرف من غير تسجيل')])).toEqual([])
    expect(run([count('2026-01-01', 5, 'زيادة')])).toMatchObject([{ since: '2026-01-01' }])
  })

  it('starts again from below zero, and names the later of two deliveries of a day', () => {
    const below = [went('2026-01-01', 2), came('2026-05-01', 6, { supplier: 'الأولى' })]
    const second = came('2026-05-01', 1, { supplier: 'التانية' })
    expect(run([second, ...below].reverse())).toMatchObject([
      { since: '2026-05-01', supplier: 'التانية' },
    ])
    expect(run([second, ...below])).toMatchObject([{ supplier: 'التانية' }])
  })

  it('takes no notice of cancelled documents', () => {
    const issue = went('2026-11-01')
    const undo = mov({ type: 'تسوية', businessDate: '2026-11-02', reverses: issue.id })
    expect(run([came('2026-01-01'), issue, undo])).toHaveLength(1)
    const receipt = came('2026-01-01')
    const undone = mov({ type: 'تسوية', businessDate: '2026-01-02', reverses: receipt.id, qty: -5 })
    expect(run([receipt, undone, came('2026-11-20')])).toEqual([])
  })

  it('lists nothing that is not in stock, and starts at the months asked', () => {
    expect(run([came('2026-01-01')], 6, 0)).toEqual([])
    expect(run([came('2026-06-22')])).toHaveLength(1)
    expect(run([came('2026-06-23')])).toEqual([])
  })

  it('puts the most money first', () => {
    const rows = stagnantItems({
      rows: [
        { item: item('SCR-01'), balance: 1 },
        { item: item('SCR-02'), balance: 3 },
      ],
      movements: [came('2026-01-01'), came('2026-02-01', 5, { itemCode: 'SCR-02' })],
      today: '2026-12-22',
      atLeast: 3,
    })
    expect(rows.map((r) => r.item.code)).toEqual(['SCR-02', 'SCR-01'])
  })
})

it('counts whole months, and knows where the journal starts', () => {
  expect(monthsBetween('2025-12-23', '2026-12-22')).toBe(11)
  expect(monthsBetween('2025-12-22', '2026-12-22')).toBe(12)
  expect(journalStart([came('2026-02-01'), came('2026-01-01')])).toBe('2026-01-01')
  const typo = came('2006-01-01')
  const undo = mov({ type: 'تسوية', businessDate: '2026-01-02', reverses: typo.id })
  expect(journalStart([typo, undo, came('2026-02-01')])).toBe('2026-02-01')
  expect(journalStart([])).toBeNull()
})
