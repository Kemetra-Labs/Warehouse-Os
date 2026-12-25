import { describe, expect, it } from 'vitest'
import { planBudget } from '../../../src/domain/budget'
import type { ReorderRow } from '../../../src/domain/reports'
import { item } from '../../helpers/exportFixtures'

/** `perMonth` asked for, `suggested` needed, at `price` piastres. */
const row = (
  code: string,
  over: Partial<ReorderRow> & { readonly price?: number } = {},
): ReorderRow => {
  const { price = 100, ...rest } = over
  const r = {
    item: item(code, { priceMinor: price, page: Number(code.slice(4)) }),
    balance: 0,
    reorder: 5,
    status: 'نافد',
    monthly: 0,
    perMonth: 0,
    onTheWay: 0,
    suggested: 5,
    ...rest,
  }
  return { ...r, valueMinor: r.suggested * price }
}
const picked = (rows: readonly ReorderRow[]) => rows.map((r) => [r.item.code, r.suggested])

describe('a budget over the reorder list', () => {
  it('buys the whole list when the money covers it, and says what is over', () => {
    const plan = planBudget([row('SCR-01'), row('SCR-02', { price: 300 })], 2500)
    expect(picked(plan.buy)).toEqual([
      ['SCR-01', 5],
      ['SCR-02', 5],
    ])
    expect(plan).toMatchObject({ spentMinor: 2000, remainingMinor: 500, shortMinor: 0, left: [] })
  })

  it('keeps the items going for as long as each other, by what each is asked for', () => {
    const plan = planBudget(
      [
        row('SCR-01', { perMonth: 10, suggested: 30 }),
        row('SCR-02', { perMonth: 5, suggested: 15 }),
        row('SCR-03', { perMonth: 5, balance: 5, suggested: 10 }),
      ],
      1500,
    )
    // A month of each: the third has its month in the store.
    expect(picked(plan.buy)).toEqual([
      ['SCR-01', 10],
      ['SCR-02', 5],
    ])
    expect(picked(plan.left)).toEqual([['SCR-03', 0]])
    expect(plan.shortMinor).toBe(4000)
  })

  it('does not spend it on a dear item asked for once a year before the everyday ones', () => {
    const plan = planBudget(
      [
        row('SCR-01', { perMonth: 30, suggested: 90 }),
        row('NAL-02', { perMonth: 1 / 12, suggested: 5, price: 8000 }),
      ],
      10_000,
    )
    expect(picked(plan.buy)).toEqual([['SCR-01', 90]])
    // 9,000 and 40,000 are needed, and the 1,000 over counts.
    expect(plan).toMatchObject({ remainingMinor: 1000, shortMinor: 39_000 })
  })

  it('counts what is on the way as there', () => {
    const plan = planBudget(
      [row('SCR-01', { perMonth: 5, onTheWay: 4 }), row('SCR-02', { perMonth: 4 })],
      100,
    )
    expect(picked(plan.buy)).toEqual([['SCR-02', 1]])
  })

  it('starts with what is below zero, and leaves what nobody asked for to the end', () => {
    const plan = planBudget(
      [
        row('SCR-01', { perMonth: 0 }),
        row('SCR-02', { perMonth: 9, suggested: 2 }),
        row('SCR-03', { perMonth: 0, balance: -2, suggested: 2 }),
      ],
      500,
    )
    expect(picked(plan.buy)).toEqual([
      ['SCR-03', 2],
      ['SCR-02', 2],
      ['SCR-01', 1],
    ])
  })

  it('passes over a piece dearer than what is left, and goes on with the rest', () => {
    const plan = planBudget(
      [row('NAL-01', { price: 90_000, perMonth: 9 }), row('SCR-02', { perMonth: 1 })],
      1000,
    )
    expect(picked(plan.buy)).toEqual([['SCR-02', 5]])
    expect(picked(plan.left)).toEqual([['NAL-01', 0]])
    expect(plan.left[0]?.needed).toBe(5)
  })

  it('takes the cheaper of two that are as urgent', () => {
    const rows = [row('SCR-01', { price: 150, perMonth: 1 }), row('SCR-02', { perMonth: 1 })]
    expect(picked(planBudget(rows, 150).buy)).toEqual([['SCR-02', 1]])
    const below = [
      row('SCR-01', { price: 150, perMonth: 1, balance: -2 }),
      row('SCR-02', { perMonth: 1, balance: -1 }),
    ]
    expect(picked(planBudget(below, 150).buy)).toEqual([['SCR-02', 1]])
  })

  it('never takes an item with no price for free', () => {
    const plan = planBudget([row('SCR-01', { price: 0, perMonth: 3 }), row('SCR-02')], 200)
    expect(picked(plan.buy)).toEqual([['SCR-02', 2]])
    expect(plan.unpriced.map((r) => [r.item.code, r.needed])).toEqual([['SCR-01', 5]])
  })

  it('buys nothing with nothing', () => {
    const plan = planBudget([row('SCR-01')], 0)
    expect(plan.buy).toEqual([])
    expect(plan).toMatchObject({ spentMinor: 0, remainingMinor: 0, shortMinor: 500 })
  })

  it('plans the other companies the same after one company’s part was ordered', () => {
    // A small generator of its own, so that a failure comes back the same.
    let seed = 7
    const upTo = (n: number): number => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed % n
    }
    for (let round = 0; round < 100; round += 1) {
      const rows = Array.from({ length: 12 }, (_, i) =>
        row(`SCR-${String(i + 10)}`, {
          price: 100 + upTo(5000),
          perMonth: upTo(8) / 2,
          balance: upTo(6) - 2,
          suggested: upTo(12),
        }),
      )
      const plan = planBudget(rows, 5000 + upTo(60_000))
      const total = plan.buy.reduce((n, r) => n + r.valueMinor, 0)
      expect(total).toBe(plan.spentMinor)
      expect(plan.remainingMinor).toBeGreaterThanOrEqual(0)
      const bought = new Map(plan.buy.map((r) => [r.item.code, r.suggested]))
      const first = (r: ReorderRow): boolean => r.item.page % 2 === 0
      const ordered = rows.map((r) => {
        const qty = first(r) ? (bought.get(r.item.code) ?? 0) : 0
        return { ...r, onTheWay: r.onTheWay + qty, suggested: r.suggested - qty }
      })
      const paid = plan.buy.filter(first).reduce((n, r) => n + r.valueMinor, 0)
      const again = planBudget(ordered, plan.budgetMinor - paid)
      const byCode = (list: readonly ReorderRow[]) => new Map(picked(list) as [string, number][])
      expect(byCode(again.buy)).toEqual(byCode(plan.buy.filter((r) => !first(r))))
    }
  })
})
