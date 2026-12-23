/**
 * Why an item is below zero. The book can only show less than nothing because something was not
 * written down, or was written wrong: this finds the documents to look at before a settlement
 * hides the mistake.
 */
import { toMillis } from './dates'
import type { IssueRow, MovementRow, ReceiptRow } from './entry'
import { buildHistory, describeDocument } from './itemHistory'
import { returnableLines } from './returns'
import { MOVEMENT_TYPES } from './types'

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
  readonly counted: number
  readonly invoiced: number
}

export interface PostedReceipt {
  readonly id: string
  readonly supplier: string
  readonly deliveryNo: string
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
  /** The latest receipts it came in, newest first. */
  readonly receipts: readonly PostedReceipt[]
  /** The latest batches the item went out in, newest first. */
  readonly batches: readonly IssuedBatch[]
  /** How many movements the book holds of it: a change means the balance is made of other things. */
  readonly moves: number
}

export interface NegativeInput {
  readonly itemCode: string
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly ReceiptRow[]
  readonly issueBatches: readonly IssueRow[]
}

const MAX_LISTED = 5

/**
 * Without issues and returns that were cancelled: they are put right already. A cancelled receipt
 * stays, since the stock it took back is a reason of its own.
 */
function withoutUndone(own: readonly MovementRow[]): MovementRow[] {
  const goods: readonly string[] = [MOVEMENT_TYPES.ISSUE, MOVEMENT_TYPES.RETURN]
  const byId = new Map(own.map((m) => [m.id, m]))
  const undone = new Set<string>()
  for (const m of own) {
    const original = m.reverses === null ? undefined : byId.get(m.reverses)
    if (!original || !goods.includes(original.type)) continue
    undone.add(original.id)
    undone.add(m.id)
  }
  return own.filter((m) => !undone.has(m.id))
}

function crossedZero(own: readonly MovementRow[], itemCode: string): CrossedZero | null {
  const history = buildHistory(withoutUndone(own), itemCode, toMillis)
  const at = history.map((h) => h.balanceAfter >= 0).lastIndexOf(true) + 1
  const entry = history[at]
  if (!entry) return null
  const { movement: m } = entry
  const { label, link } = describeDocument(m)
  return {
    day: m.businessDate,
    qty: -entry.effect,
    label: m.reverses === null ? label : `إلغاء ${label}`,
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
    return [
      {
        id: r.id,
        supplier: r.supplier.trim(),
        day: r.businessDate,
        counted: lines.reduce((n, l) => n + l.countedQty, 0),
        invoiced: lines.reduce((n, l) => n + l.invoicedQty, 0),
      },
    ]
  })
  const posted = receipts
    .flatMap((r): PostedReceipt[] => {
      if (r.status !== 'posted') return []
      const lines = r.lines.filter((l) => l.itemCode === itemCode)
      if (lines.length === 0) return []
      const qty = lines.reduce((n, l) => n + l.countedQty, 0)
      const { id, deliveryNo, businessDate: day } = r
      return [{ id, supplier: r.supplier.trim(), deliveryNo: deliveryNo.trim(), day, qty }]
    })
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, MAX_LISTED)
  const batches = issueBatches
    .flatMap((b): IssuedBatch[] => {
      if (b.status !== 'posted') return []
      const qty = returnableLines(own, b.id).reduce((n, l) => n + l.left, 0)
      return qty === 0 ? [] : [{ id: b.id, number: b.number, rep: b.rep, day: b.businessDate, qty }]
    })
    .sort((a, b) => b.day.localeCompare(a.day) || b.number - a.number)
    .slice(0, MAX_LISTED)
  return {
    crossed: crossedZero(own, itemCode),
    deliveries,
    receipts: posted,
    batches,
    moves: own.length,
  }
}
