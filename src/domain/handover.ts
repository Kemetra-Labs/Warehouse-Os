/**
 * محضر تسليم وتسلّم العهدة: what the storekeeper answers for at the end of a day, for whoever takes
 * the store over or a committee that comes to count it. Nothing of it is stored: it is read from
 * the journal, so the paper of an older day can be made again.
 */
import { storeAsOf, type AsOf } from './asOf'
import { countDay, countedLines, variance, type CountedLine } from './count'
import { settledTwice } from './countCheck'
import { cairoToday, toMillis } from './dates'
import type { CountRow, IssueRow, MovementRow, ReceiptRow } from './entry'
import type { Settlement } from './missing'
import { repeatedDeliveries, type RepeatedDelivery } from './receipt'
import { monthlyReport } from './reports'
import type { Item } from './types'

export const HANDOVER_REASONS = ['leave', 'transfer', 'committee'] as const
export type HandoverReason = (typeof HANDOVER_REASONS)[number]

export interface HandoverInput {
  /** The stored items, with their own price and when it was set by hand. */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly ReceiptRow[]
  readonly issueBatches: readonly IssueRow[]
  readonly counts: readonly CountRow[]
  readonly settlements: readonly Settlement[]
  /** `YYYY-MM-DD`: the store as this day ended, or as it is now for today. */
  readonly day: string
  readonly today: string
}

export interface HeldItem {
  readonly item: Item
  readonly balance: number
  /** The price in use on the day. */
  readonly priceMinor: number
  readonly valueMinor: number
  /** The day it was last counted itself; null when no count that stands holds it. */
  readonly countedOn: string | null
}

export interface CountDifference {
  readonly count: CountRow
  readonly line: CountedLine
}

/** Pieces and their value, both positive. */
export interface Sum {
  readonly pieces: number
  readonly minor: number
}

export interface Handover extends Pick<AsOf, 'loans' | 'missing' | 'twice' | 'oversettled'> {
  /** Every item in use, and a stopped one the book still holds, by its page. */
  readonly held: readonly HeldItem[]
  readonly pieces: number
  readonly valueMinor: number
  /** The day of the last count of the whole store, though it may have left items out. */
  readonly countedFrom: string | null
  /** Every count that stood on the day. */
  readonly counts: number
  /**
   * What they found different from the book, of each item since the last count of the whole store
   * that held it: a count that left an item out hides nothing of it. The balances are already the
   * corrected ones.
   */
  readonly differences: readonly CountDifference[]
  readonly shortage: Sum
  readonly surplus: Sum
  /** Items with a balance that no count held since `countedFrom`. */
  readonly uncounted: number
  /** Items whose difference two counts both settled: their balance is wrong. */
  readonly settledTwice: readonly string[]
  /** Deliveries posted more than once, short or not: their pieces are in the balances twice. */
  readonly repeated: readonly RepeatedDelivery<ReceiptRow>[]
  /** Documents up to the day nobody posted yet: they are in none of the papers. */
  readonly drafts: number
  /** Movements up to the day that were posted after it. */
  readonly postedLate: number
}

const sumOf = (lines: readonly CountedLine[], sign: 1 | -1): Sum =>
  lines
    .map((l) => ({ pieces: variance(l) * sign, price: l.priceMinor }))
    .filter((d) => d.pieces > 0)
    .reduce((a, d) => ({ pieces: a.pieces + d.pieces, minor: a.minor + d.pieces * d.price }), {
      pieces: 0,
      minor: 0,
    })

export function handover(input: HandoverInput): Handover {
  const { items, issueBatches, day, today } = input
  const store = storeAsOf({ ...input, until: day })
  // The month's statement, stopped on the day: its closing balances at the prices of the day.
  const { rows, totals } = monthlyReport({
    items,
    movements: input.movements,
    month: day.slice(0, 7),
    today: day,
  })

  const standing = input.counts
    .filter((c) => c.businessDate <= day && (c.status === 'posted' || store.cancelledLater(c)))
    .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.id.localeCompare(b.id))
  const countedOn = new Map<string, string>()
  // A count is dated by its last item, so what it holds is told apart from the day of each item.
  const heldOn = new Map<string, string>()
  const wholeOn = new Map<string, string>()
  for (const c of standing) {
    for (const l of countedLines(c.lines)) {
      const own = l.countedAtMs > 0 ? cairoToday(new Date(l.countedAtMs)) : c.businessDate
      const on = own < c.businessDate ? own : c.businessDate
      if (on >= (countedOn.get(l.itemCode) ?? '')) countedOn.set(l.itemCode, on)
      heldOn.set(l.itemCode, c.businessDate)
      if (c.scope === '') wholeOn.set(l.itemCode, c.businessDate)
    }
  }
  const countedFrom = standing.filter((c) => c.scope === '').at(-1)?.businessDate ?? null
  const differences = standing.flatMap((count) =>
    countedLines(count.lines)
      .filter((l) => variance(l) !== 0 && count.businessDate >= (wholeOn.get(l.itemCode) ?? ''))
      .map((line) => ({ count, line })),
  )
  // As they stood: neither a count nor a cancel that came after the day.
  const stood = standing.map((c) => ({ ...c, status: 'posted' as const }))
  const lines = differences.map((d) => d.line)

  const held = rows
    .filter((r) => r.item.active || r.closing !== 0)
    .map((r): HeldItem => ({
      item: r.item,
      balance: r.closing,
      priceMinor: r.priceMinor,
      valueMinor: r.valueMinor,
      countedOn: countedOn.get(r.item.code) ?? null,
    }))
  const isDraft = (d: { readonly status: string }): boolean => d.status === 'draft'

  return {
    loans: store.loans,
    missing: store.missing,
    twice: store.twice,
    oversettled: store.oversettled,
    held,
    pieces: totals.closing,
    valueMinor: totals.valueMinor,
    countedFrom,
    counts: standing.length,
    differences,
    shortage: sumOf(lines, -1),
    surplus: sumOf(lines, 1),
    uncounted: held.filter(
      (h) => h.balance !== 0 && (heldOn.get(h.item.code) ?? '') < (countedFrom ?? '0'),
    ).length,
    settledTwice: [...new Set(stood.flatMap((c) => settledTwice(c, stood)))],
    repeated: repeatedDeliveries(store.receipts),
    drafts:
      [...input.receipts, ...issueBatches].filter((d) => isDraft(d) && d.businessDate <= day)
        .length +
      // A count is posted under the day its last item was counted, not the day it was started.
      input.counts.filter((c) => isDraft(c) && countDay(c, today) <= day).length,
    postedLate: store.movements.filter((m) => {
      const ms = toMillis(m.postedAt)
      return m.source.kind !== 'import' && ms > 0 && cairoToday(new Date(ms)) > day
    }).length,
  }
}
