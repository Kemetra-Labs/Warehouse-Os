/**
 * ملف آخر الشهر: the papers of one month together, all of them as of its last day, so that they
 * agree with the month's statement whenever they are printed. A loan paid back since, or a missing
 * piece that came since, is still open in the file of the month it was open in.
 */
import { storeAsOf } from './asOf'
import { countDay, countedLines, dailyCodes, type CountedLine } from './count'
import { settledTwice } from './countCheck'
import type { CountRow, IssueRow, MovementRow, ReceiptRow } from './entry'
import { itemBalances } from './ledger'
import type { Loan } from './loan'
import type { Settlement, Shortage } from './missing'
import type { RepeatedDelivery } from './receipt'
import { monthlyReport, type MonthlyReport } from './reports'
import { shortages, type ShortageRow } from './shortages'
import type { Item } from './types'

export interface MonthEndInput {
  /** The stored items, with their own price and when it was set by hand. */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly ReceiptRow[]
  readonly issueBatches: readonly IssueRow[]
  readonly counts: readonly CountRow[]
  readonly settlements: readonly Settlement[]
  /** `YYYY-MM` */
  readonly month: string
  readonly today: string
}

/** A line of a short daily count, with the count it is from. */
export interface DailyLine {
  readonly count: CountRow
  readonly line: CountedLine
}

export interface MonthEnd {
  readonly monthly: MonthlyReport
  readonly shortages: readonly ShortageRow[]
  /** Counts of the store or of a category: each is a record of its own. The oldest first. */
  readonly counts: readonly CountRow[]
  /** The short daily counts, on one paper: a page for each would be most of the file. */
  readonly daily: readonly DailyLine[]
  readonly dailyCounts: number
  /** Items whose difference two of these counts both settled: their balance is wrong. */
  readonly settledTwice: readonly string[]
  /** The loans with something still owed, the oldest first. */
  readonly loans: readonly Loan[]
  /** The pieces the companies still owe, the oldest first. */
  readonly missing: readonly Shortage[]
  /** Deliveries posted more than once, whose missing pieces may be counted twice. */
  readonly twice: readonly RepeatedDelivery<ReceiptRow>[]
  /** More was written as settled than was missing. */
  readonly oversettled: boolean
  /** Documents of the month nobody posted yet: they are in none of the papers. */
  readonly drafts: number
}

export function monthEnd(input: MonthEndInput): MonthEnd {
  const { items, issueBatches, month, today } = input
  const monthly = monthlyReport({ items, movements: input.movements, month, today })
  const { until } = monthly
  const { movements, receipts, cancelledLater, loans, missing, twice, oversettled } = storeAsOf({
    ...input,
    until,
  })
  const balances = itemBalances(movements)

  const counts = input.counts
    // One cancelled later stays: its differences are still in the month's statement.
    .filter((c) => c.businessDate.startsWith(month) && (c.status === 'posted' || cancelledLater(c)))
    .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.id.localeCompare(b.id))
  const daily = counts.filter((c) => dailyCodes(c.scope) !== null)

  const isDraft = (d: { readonly status: string }): boolean => d.status === 'draft'

  return {
    monthly,
    shortages: shortages({
      rows: items.map((item) => ({ item, balance: balances.get(item.code) ?? 0 })),
      movements,
      issueBatches,
      from: `${month}-01`,
      to: until,
    }),
    counts: counts.filter((c) => !daily.includes(c)),
    daily: daily.flatMap((count) => countedLines(count.lines).map((line) => ({ count, line }))),
    dailyCounts: daily.length,
    settledTwice: [...new Set(counts.flatMap((c) => settledTwice(c, input.counts)))],
    loans,
    missing,
    twice,
    oversettled,
    drafts:
      [...receipts, ...issueBatches].filter((d) => isDraft(d) && d.businessDate.startsWith(month))
        .length +
      // A count is posted under the day its last item was counted, not the day it was started.
      input.counts.filter((c) => isDraft(c) && countDay(c, today).startsWith(month)).length,
  }
}
