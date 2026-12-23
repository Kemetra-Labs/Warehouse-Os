import { describe, expect, it } from 'vitest'
import { dailyCodes, dailyScope, scopeLabel } from '../../../src/domain/count'
import { dailyOf, pickDaily, type DailyInput } from '../../../src/domain/dailyCount'
import { item } from '../../helpers/exportFixtures'

const today = '2026-12-23'
const row = (code: string, balance = 5, over: Parameters<typeof item>[1] = {}) => ({
  item: item(code, { priceMinor: 100, ...over }),
  balance,
})
const issued = (itemCode: string) => ({
  itemCode,
  type: 'صرف' as const,
  businessDate: '2026-12-20',
})
const counted = (itemCode: string, businessDate: string, status = 'posted') => ({
  businessDate,
  status,
  scope: 'x',
  lines: [{ itemCode, countedQty: 1, bookQty: 1 }],
})
const pick = (over: Partial<DailyInput> & Pick<DailyInput, 'rows'>) =>
  pickDaily({ movements: [], counts: [], today, ...over } as DailyInput)

describe('pickDaily', () => {
  it('takes what moves and what is worth most, a few at a time', () => {
    const rows = [row('A'), row('B'), row('C', 5, { priceMinor: 90_000 })]
    expect(pick({ rows, movements: [issued('B')], size: 2 })).toEqual(['B', 'C'])
  })

  it('leaves what was counted this week, but not what is below zero', () => {
    const counts = [counted('A', '2026-12-22'), counted('B', '2026-12-22')] as never
    expect(pick({ rows: [row('A'), row('B', -1), row('C')], counts })).toEqual(['B', 'C'])
  })

  it('puts the longest uncounted first, and forgets a cancelled count', () => {
    const counts = [
      counted('A', '2026-12-01'),
      counted('B', '2026-10-01'),
      counted('C', '2026-12-22', 'cancelled'),
    ] as never
    expect(pick({ rows: [row('A'), row('B'), row('C')], counts, size: 2 })).toEqual(['B', 'C'])
  })

  it('skips an empty shelf that nothing moved, and what an open count has in hand', () => {
    const counts = [
      counted('B', '2026-10-01', 'draft'),
      { businessDate: '2026-12-22', status: 'draft', scope: dailyScope(['D']), lines: [] },
    ] as never
    const rows = [row('A', 0), row('B', -1), row('C'), row('D')]
    expect(pick({ rows, counts })).toEqual(['C'])
  })

  it('offers nothing beside an open count of the whole store', () => {
    const counts = [{ businessDate: today, status: 'draft', scope: '', lines: [] }] as never
    expect(pick({ rows: [row('A')], counts })).toEqual([])
  })

  it('takes no cancelled issue for movement', () => {
    const movements = [
      { ...issued('A'), id: 'i1' },
      { itemCode: 'A', type: 'تسوية' as const, businessDate: today, id: 'r', reverses: 'i1' },
    ]
    expect(pick({ rows: [row('A', 0), row('B')], movements })).toEqual(['B'])
  })
})

describe('a daily scope', () => {
  const scope = dailyScope(['A', 'B|C'])

  it('keeps its items and is named for what it is', () => {
    expect(dailyCodes(scope)).toEqual(['A', 'B|C'])
    expect(scopeLabel(scope)).toBe('عدّ يومي')
    expect(dailyCodes('شرائح')).toBeNull()
    expect(dailyCodes('daily:{')).toEqual([])
  })

  it('is found for its day, unless cancelled', () => {
    const c = { scope, businessDate: today, status: 'draft' }
    expect(dailyOf([c], today)).toBe(c)
    expect(dailyOf([{ ...c, status: 'cancelled' }], today)).toBeUndefined()
    // Left open, it is still the one to go on with; posted, it was that day's.
    expect(dailyOf([c], '2026-12-24')).toBe(c)
    expect(dailyOf([{ ...c, status: 'posted' }], '2026-12-24')).toBeUndefined()
  })
})
