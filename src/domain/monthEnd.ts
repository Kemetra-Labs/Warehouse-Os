/**
 * ملف آخر الشهر: the papers of one month together, all of them as of its last day, so that they
 * agree with the month's statement whenever they are printed. A loan paid back since, or a missing
 * piece that came since, is still open in the file of the month it was open in.
 */
import { countDay, countedLines, dailyCodes, type CountedLine } from './count'
import { settledTwice } from './countCheck'
import { cairoToday, toMillis } from './dates'
import type { CountRow, IssueRow, MovementRow, ReceiptRow } from './entry'
import { itemBalances } from './ledger'
import { loans, type Loan } from './loan'
import { followShortages, type Settlement, type Shortage } from './missing'
import { repeatedDeliveries, type RepeatedDelivery } from './receipt'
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

/**
 * The day each document was cancelled, by its id, as the statement has it: the day written on its
 * reversals. The server's stamp can be a day later, when the device had no network.
 */
function reversalDays(movements: readonly MovementRow[]): ReadonlyMap<string, string> {
  const byId = new Map(movements.map((m) => [m.id, m]))
  const out = new Map<string, string>()
  for (const m of movements) {
    const source = m.reverses === null ? null : (byId.get(m.reverses)?.source.id ?? null)
    if (source !== null) out.set(source, m.businessDate)
  }
  return out
}

/**
 * The receipts as they stood on `until`: one cancelled later was still posted, as it still is in
 * the statement. When a corrected copy took its place, the copy alone speaks for the delivery, or
 * its missing pieces would be claimed twice.
 */
function receiptsAt(
  receipts: readonly ReceiptRow[],
  cancelledLater: (r: ReceiptRow) => boolean,
): ReceiptRow[] {
  const later = new Set(receipts.filter(cancelledLater).map((r) => r.id))
  const stood = receipts.map((r) => (later.has(r.id) ? { ...r, status: 'posted' as const } : r))
  const replaced = new Set(
    repeatedDeliveries(stood)
      .filter((d) => d.receipts.some((r) => !later.has(r.id)))
      .flatMap((d) => d.receipts.filter((r) => later.has(r.id)).map((r) => r.id)),
  )
  return stood.filter((r) => !replaced.has(r.id))
}

export function monthEnd(input: MonthEndInput): MonthEnd {
  const { items, issueBatches, month, today } = input
  const monthly = monthlyReport({ items, movements: input.movements, month, today })
  const { until } = monthly
  const movements = input.movements.filter((m) => m.businessDate <= until)
  const cancelDays = reversalDays(input.movements)
  const cancelledLater = (d: {
    readonly id: string
    readonly status: string
    readonly cancelledAt: object | null
  }): boolean => {
    if (d.status !== 'cancelled') return false
    // A count with no differences wrote nothing to reverse; an unstamped cancel is of just now.
    const ms = toMillis(d.cancelledAt)
    return (cancelDays.get(d.id) ?? (ms > 0 ? cairoToday(new Date(ms)) : today)) > until
  }
  const receipts = receiptsAt(
    input.receipts.filter((r) => r.businessDate <= until),
    cancelledLater,
  )
  const balances = itemBalances(movements)

  const counts = input.counts
    // One cancelled later stays: its differences are still in the month's statement.
    .filter((c) => c.businessDate.startsWith(month) && (c.status === 'posted' || cancelledLater(c)))
    .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.id.localeCompare(b.id))
  const daily = counts.filter((c) => dailyCodes(c.scope) !== null)

  const followed = followShortages(
    receipts,
    input.settlements.filter((s) => s.day <= until),
  )
  const missing = followed.filter((s) => s.remaining > 0)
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
    loans: loans(movements)
      .filter((l) => l.over > 0 || (!l.cancelled && l.left > 0))
      .sort((a, b) => a.day.localeCompare(b.day) || a.number - b.number),
    missing,
    twice: repeatedDeliveries(receipts).filter((d) =>
      d.receipts.some((r) => missing.some((s) => s.receiptId === r.id)),
    ),
    oversettled: followed.some(
      (s) => s.settled > s.short || s.settlements.some((w) => w.overdrawn),
    ),
    drafts:
      [...receipts, ...issueBatches].filter((d) => isDraft(d) && d.businessDate.startsWith(month))
        .length +
      // A count is posted under the day its last item was counted, not the day it was started.
      input.counts.filter((c) => isDraft(c) && countDay(c, today).startsWith(month)).length,
  }
}
