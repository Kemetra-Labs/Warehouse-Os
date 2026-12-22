import { describe, expect, it } from 'vitest'
import type { CountRow } from '../../../src/domain/entry'
import { buildHistory, type HistoryMovement } from '../../../src/domain/itemHistory'
import { itemStatement } from '../../../src/domain/itemStatement'

const move = (id: string, day: string, type: HistoryMovement['type'], qty: number) =>
  ({
    id,
    type,
    qty,
    itemCode: 'A',
    businessDate: day,
    postedAt: { toMillis: () => 1 },
    reverses: null,
  }) as unknown as HistoryMovement
const history = buildHistory(
  [
    move('1', '2026-10-01', 'إضافة', 10),
    move('2', '2026-11-05', 'صرف', 3),
    move('3', '2026-11-20', 'مرتجع', 1),
    move('4', '2026-12-01', 'صرف', 2),
  ],
  'A',
  () => 0,
)
const count = (id: string, day: string, countedQty: number, over: Partial<CountRow> = {}) =>
  ({
    id,
    status: 'posted',
    lines: [{ itemCode: 'A', countedQty, bookQty: 7, countedAtMs: Date.parse(`${day}T10:00Z`) }],
    ...over,
  }) as unknown as CountRow

describe('itemStatement', () => {
  const counts = [
    count('match', '2026-11-05', 7),
    count('differs', '2026-11-06', 6),
    count('cancelled', '2026-11-07', 7, { status: 'cancelled' }),
    count('later', '2026-12-05', 7),
  ]
  const base = { itemCode: 'A', history, counts }

  it('opens on what was there before, and closes on the ledger’s balance', () => {
    const s = itemStatement({ ...base, from: '2026-11-01', to: '2026-11-30' })
    expect(s).toMatchObject({ opening: 10, received: 1, spent: 3, closing: 8 })
    expect(
      s.rows.map((r) => (r.kind === 'movement' ? r.entry.id : `${r.id}@${r.balance}`)),
    ).toEqual(['2', 'match@7', '3'])
  })

  it('a match stands before what was posted after the count, the same day', () => {
    const late = Date.parse('2026-11-05T15:00Z')
    const rows = buildHistory(
      [
        move('1', '2026-10-01', 'إضافة', 7),
        { ...move('2', '2026-11-05', 'صرف', 3), postedAt: { toMillis: () => late } },
      ] as HistoryMovement[],
      'A',
      () => 0,
    )
    const s = itemStatement({
      itemCode: 'A',
      history: rows,
      counts: [count('match', '2026-11-05', 7)],
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(s.rows.map((r) => (r.kind === 'movement' ? r.entry.id : r.balance))).toEqual([7, '2'])
  })

  it('without a start it has the whole history', () => {
    const s = itemStatement({ ...base, from: '', to: '2026-12-31' })
    expect(s).toMatchObject({ opening: 0, closing: 6 })
    expect(s.rows).toHaveLength(6)
  })

  it('a time with no movement keeps its balance', () => {
    const s = itemStatement({ ...base, counts: [], from: '2026-12-10', to: '2026-12-20' })
    expect(s).toEqual({ opening: 6, received: 0, spent: 0, closing: 6, rows: [] })
  })
})
