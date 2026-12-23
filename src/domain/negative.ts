/**
 * Why an item is below zero. The book can only show less than nothing because something was not
 * written down, or was written wrong: this finds the documents to look at before a settlement
 * hides the mistake.
 */
import { toMillis } from './dates'
import type { IssueRow, MovementRow, ReceiptRow } from './entry'
import { buildHistory, describeDocument } from './itemHistory'
import { returnableLines } from './returns'

export interface CrossedZero {
  readonly day: string
  /** What the movement took, as a positive number. */
  readonly qty: number
  readonly label: string
  readonly link: string | null
  /** What was written when it was issued beyond the balance. */
  readonly reason: string | null
}

export interface OpenDelivery {
  readonly id: string
  readonly supplier: string
  readonly day: string
  readonly qty: number
}

export interface IssuedBatch {
  readonly id: string
  readonly number: number
  readonly rep: string
  readonly day: string
  /** What is still out of it. */
  readonly qty: number
}

export interface NegativeTrail {
  /** The movement that took the balance below zero, where it still is. */
  readonly crossed: CrossedZero | null
  /** Receipts not posted yet that hold the item. */
  readonly deliveries: readonly OpenDelivery[]
  /** The latest batches the item went out in, newest first. */
  readonly batches: readonly IssuedBatch[]
}

export interface NegativeInput {
  readonly itemCode: string
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly ReceiptRow[]
  readonly issueBatches: readonly IssueRow[]
}

const MAX_BATCHES = 5

function crossedZero(own: readonly MovementRow[], itemCode: string): CrossedZero | null {
  const history = buildHistory(own, itemCode, toMillis)
  const at = history.map((h) => h.balanceAfter >= 0).lastIndexOf(true) + 1
  const entry = history[at]
  if (!entry) return null
  const { movement: m } = entry
  const { label, link } = describeDocument(m)
  return {
    day: m.businessDate,
    qty: -entry.effect,
    label,
    link,
    // Only an issue keeps it apart from the label.
    reason: m.source.kind === 'issue' && m.reverses === null ? m.reason : null,
  }
}

export function negativeTrail(input: NegativeInput): NegativeTrail {
  const { itemCode, movements, receipts, issueBatches } = input
  const own = movements.filter((m) => m.itemCode === itemCode)
  const deliveries = receipts.flatMap((r): OpenDelivery[] => {
    if (r.status !== 'draft') return []
    const lines = r.lines.filter((l) => l.itemCode === itemCode)
    if (lines.length === 0) return []
    const qty = lines.reduce((n, l) => n + (l.countedQty || l.invoicedQty), 0)
    return [{ id: r.id, supplier: r.supplier.trim(), day: r.businessDate, qty }]
  })
  const batches = issueBatches
    .flatMap((b): IssuedBatch[] => {
      if (b.status !== 'posted') return []
      const qty = returnableLines(own, b.id).reduce((n, l) => n + l.left, 0)
      return qty === 0 ? [] : [{ id: b.id, number: b.number, rep: b.rep, day: b.businessDate, qty }]
    })
    .sort((a, b) => b.day.localeCompare(a.day) || b.number - a.number)
    .slice(0, MAX_BATCHES)
  return { crossed: crossedZero(own, itemCode), deliveries, batches }
}
