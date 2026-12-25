/**
 * What to buy first when the money does not cover the whole reorder list. Each piece goes to the
 * item that will miss it soonest, counting what was already picked for it. A dear item asked for
 * once a year is not missed before the everyday ones, though both shelves are empty.
 */
import type { ReorderRow } from './reports'

export interface PlannedRow extends ReorderRow {
  /** What the reorder list asks for; `suggested` is what the money buys of it. */
  readonly needed: number
}

export interface BudgetPlan {
  readonly budgetMinor: number
  /** What to buy, the most urgent first. */
  readonly buy: readonly PlannedRow[]
  /** Needed, and not a piece of it in the money, the most urgent first. */
  readonly left: readonly PlannedRow[]
  /** Needed, and no price is known: nobody can say what it takes from the money. */
  readonly unpriced: readonly PlannedRow[]
  readonly spentMinor: number
  readonly remainingMinor: number
  /** What is missing, over the budget, to buy everything needed that has a price. */
  readonly shortMinor: number
}

interface Pick {
  readonly row: ReorderRow
  qty: number
}

/**
 * Months until one more piece than there is would be asked for. Below zero comes before
 * everything, and what nobody asked for after it.
 */
function missedIn({ row, qty }: Pick): number {
  const have = row.balance + row.onTheWay + qty
  if (have < 0) return -1
  return row.perMonth > 0 ? (have + 1) / row.perMonth : Infinity
}

/** How much of its reorder point is there: what tells apart the items nobody asked for. */
const filled = ({ row, qty }: Pick): number =>
  (row.balance + row.onTheWay + qty) / Math.max(1, row.reorder)

/** Negative when `a` is bought before `b`: missed sooner, then asked for more, then cheaper. */
function urgency(a: Pick, b: Pick): number {
  const [x, y] = [missedIn(a), missedIn(b)]
  if (x !== y) return x < y ? -1 : 1
  return (
    b.row.perMonth - a.row.perMonth ||
    // Nobody asked for either: they fill up together, instead of the cheapest one whole first.
    (a.row.perMonth === 0 ? filled(a) - filled(b) : 0) ||
    a.row.item.priceMinor - b.row.item.priceMinor ||
    a.row.item.page - b.row.item.page ||
    a.row.item.code.localeCompare(b.row.item.code)
  )
}

/**
 * Splits a budget over the reorder list, never more of an item than the list asks for. An item
 * whose piece costs more than what is left is passed over, and the money goes on to the next.
 */
export function planBudget(rows: readonly ReorderRow[], budgetMinor: number): BudgetPlan {
  const wanted = rows.filter((r) => r.suggested > 0)
  const picks = wanted
    .filter((r) => r.item.priceMinor > 0)
    .map((row): Pick => ({ row, qty: 0 }))
    .sort(urgency)
  let remainingMinor = budgetMinor
  let open: readonly Pick[] = picks
  for (;;) {
    const money = remainingMinor
    open = open.filter((p) => p.qty < p.row.suggested && p.row.item.priceMinor <= money)
    const [first, ...others] = open
    if (!first) break
    const next = others.reduce((best, p) => (urgency(p, best) < 0 ? p : best), first)
    next.qty += 1
    remainingMinor -= next.row.item.priceMinor
  }
  const planned = picks.map(({ row, qty }): PlannedRow => ({
    ...row,
    needed: row.suggested,
    suggested: qty,
    valueMinor: qty * row.item.priceMinor,
  }))
  return {
    budgetMinor,
    buy: planned.filter((r) => r.suggested > 0),
    left: planned.filter((r) => r.suggested === 0),
    unpriced: wanted
      .filter((r) => r.item.priceMinor <= 0)
      .map((r) => ({ ...r, needed: r.suggested, suggested: 0, valueMinor: 0 })),
    spentMinor: budgetMinor - remainingMinor,
    remainingMinor,
    shortMinor: Math.max(
      0,
      planned.reduce((n, r) => n + r.needed * r.item.priceMinor, 0) - budgetMinor,
    ),
  }
}
