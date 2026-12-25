import { describe, expect, it } from 'vitest'
import {
  parityWeek,
  parityWeekSchema,
  retirement,
  weekOf,
  type ParityWeek,
} from '../../../src/domain/parityWeeks'

const TODAY = '2026-12-25'
const week = (id: string, moved: number, wrong = 0): ParityWeek => ({
  id,
  day: id,
  total: 97,
  matched: 97 - wrong,
  moved,
})
const states = (rows: readonly ParityWeek[]) => retirement(rows, TODAY).weeks.map((w) => w.state)

describe('the week of a day', () => {
  it('begins on Saturday, also over a year end', () => {
    expect(weekOf('2026-12-19')).toBe('2026-12-19')
    expect(weekOf('2026-12-25')).toBe('2026-12-19')
    expect(weekOf('2026-12-26')).toBe('2026-12-26')
    expect(weekOf('2027-01-01')).toBe('2026-12-26')
  })
})

it("keeps what was compared, and counts only the program's own movements", () => {
  const from = (kind: string) => ({ source: { kind } })
  expect(
    parityWeek(
      { total: 97, balanceMatched: 95 },
      [from('import'), from('issue'), from('manual')],
      TODAY,
    ),
  ).toEqual({ id: '2026-12-19', day: TODAY, total: 97, matched: 95, moved: 2 })
})

describe('when the workbook can be let go', () => {
  it('is ready after four weeks that match, in whatever order they are read', () => {
    const rows = [
      week('2026-12-12', 40),
      week('2026-11-21', 10),
      week('2026-11-28', 20),
      week('2026-12-05', 30),
    ]
    expect(retirement(rows.slice(1), TODAY)).toMatchObject({ count: 3, ready: false })
    expect(retirement(rows, TODAY)).toMatchObject({
      count: 4,
      ready: true,
      comparedThisWeek: false,
    })
    expect(retirement(rows, TODAY).weeks[0]?.week.id).toBe('2026-12-12')
  })

  it('starts again after a difference, and counts the week that put it right', () => {
    const rows = [week('2026-12-05', 10), week('2026-12-12', 20, 1), week('2026-12-19', 20)]
    expect(states(rows)).toEqual(['counted', 'different', 'counted'])
    expect(retirement(rows, TODAY)).toMatchObject({ count: 1, comparedThisWeek: true })
  })

  it('does not count a match that has nothing new in it', () => {
    const rows = [week('2026-12-05', 0), week('2026-12-12', 5), week('2026-12-19', 5)]
    expect(states(rows)).toEqual(['idle', 'counted', 'idle'])
    expect(retirement(rows, TODAY).count).toBe(1)
  })

  it('does not count two comparisons of one week apart by a Saturday', () => {
    const friday = { ...week('2026-08-29', 5), day: '2026-09-04' }
    const rows = [friday, week('2026-09-05', 6), week('2026-09-12', 7)]
    expect(states(rows)).toEqual(['counted', 'soon', 'counted'])
  })

  it('tells the day it last matched, and none after a difference', () => {
    const rows = [week('2026-12-05', 5), week('2026-12-12', 5)]
    expect(retirement(rows, TODAY).matchedOn).toBe('2026-12-12')
    expect(retirement([...rows, week('2026-12-19', 9, 1)], TODAY).matchedOn).toBeNull()
  })

  it('reads no week whose day is not in it', () => {
    expect(parityWeekSchema.safeParse(week('2026-12-19', 1)).success).toBe(true)
    expect(parityWeekSchema.safeParse(week('2026-12-20', 1)).success).toBe(false)
    expect(parityWeekSchema.safeParse(week('2026-13-45', 1)).success).toBe(false)
  })

  it('is not broken by a week with no comparison', () => {
    expect(retirement([week('2026-11-07', 5), week('2026-12-19', 9)], TODAY).count).toBe(2)
  })

  it('takes a comparison of nothing for a difference', () => {
    expect(states([{ ...week('2026-12-19', 5), total: 0, matched: 0 }])).toEqual(['different'])
  })
})
