/**
 * The store as it stood at the end of a day: a loan paid back since, or a missing piece that came
 * since, is still open in a paper of the day it was open on. The month-end file and the custody
 * handover are both made of it.
 */
import { cairoToday, toMillis } from './dates'
import type { MovementRow, ReceiptRow } from './entry'
import { loans, openLoans, type Loan } from './loan'
import { followShortages, type Settlement, type Shortage } from './missing'
import { repeatedDeliveries, type RepeatedDelivery } from './receipt'

export interface AsOfInput {
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly ReceiptRow[]
  readonly settlements: readonly Settlement[]
  /** `YYYY-MM-DD`, included. */
  readonly until: string
  readonly today: string
}

interface Cancellable {
  readonly id: string
  readonly status: string
  readonly cancelledAt: object | null
}

export interface AsOf {
  readonly movements: readonly MovementRow[]
  /** The receipts as they stood: see `receiptsAt`. */
  readonly receipts: readonly ReceiptRow[]
  /** The document was cancelled only after the day, so on it it still stood. */
  readonly cancelledLater: (d: Cancellable) => boolean
  /** The loans with something still owed, the oldest first. */
  readonly loans: readonly Loan[]
  /** The pieces the companies still owe, the oldest first. */
  readonly missing: readonly Shortage[]
  /** Deliveries posted more than once, whose missing pieces may be counted twice. */
  readonly twice: readonly RepeatedDelivery<ReceiptRow>[]
  /** More was written as settled than was missing. */
  readonly oversettled: boolean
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

export function storeAsOf(input: AsOfInput): AsOf {
  const { until, today } = input
  const movements = input.movements.filter((m) => m.businessDate <= until)
  const cancelDays = reversalDays(input.movements)
  const cancelledLater = (d: Cancellable): boolean => {
    if (d.status !== 'cancelled') return false
    // A count with no differences wrote nothing to reverse; an unstamped cancel is of just now.
    const ms = toMillis(d.cancelledAt)
    return (cancelDays.get(d.id) ?? (ms > 0 ? cairoToday(new Date(ms)) : today)) > until
  }
  const receipts = receiptsAt(
    input.receipts.filter((r) => r.businessDate <= until),
    cancelledLater,
  )
  const followed = followShortages(
    receipts,
    input.settlements.filter((s) => s.day <= until),
  )
  const missing = followed.filter((s) => s.remaining > 0)
  return {
    movements,
    receipts,
    cancelledLater,
    loans: openLoans(loans(movements)).sort(
      (a, b) => a.day.localeCompare(b.day) || a.number - b.number,
    ),
    missing,
    twice: repeatedDeliveries(receipts).filter((d) =>
      d.receipts.some((r) => missing.some((s) => s.receiptId === r.id)),
    ),
    oversettled: followed.some(
      (s) => s.settled > s.short || s.settlements.some((w) => w.overdrawn),
    ),
  }
}
