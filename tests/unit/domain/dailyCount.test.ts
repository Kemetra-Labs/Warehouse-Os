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

  it('skips an empty shelf that nothing moved, and counts an open count as in hand', () => {
    const counts = [counted('B', '2026-10-01', 'draft')] as never
    expect(pick({ rows: [row('A', 0), row('B'), row('C')], counts })).toEqual(['C'])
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
    expect(dailyOf([c], '2026-12-24')).toBeUndefined()
  })
})
