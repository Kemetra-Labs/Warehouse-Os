/**
 * What was asked of the suppliers and has not come yet. An item has one order: how many pieces are
 * on the way, and since when. Nothing marks it as arrived; the receipts posted after it do.
 */
import { z } from 'zod'
import { toMillis } from './dates'
import type { MovementRow } from './entry'
import { MOVEMENT_TYPES } from './types'

export const MAX_ORDER_QTY = 99_999

export const orderSchema = z.object({
  itemCode: z.string().min(1),
  qty: z.number().int().min(1).max(MAX_ORDER_QTY),
  /** The day it was asked for, `YYYY-MM-DD`. */
  orderedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** When it was written down: a receipt posted before this was not of this order. */
  savedAt: z.custom<object>((v) => typeof v === 'object' && v !== null),
})
export type Order = z.infer<typeof orderSchema>
export type NewOrder = Omit<Order, 'savedAt'>

export interface OnTheWay {
  readonly itemCode: string
  readonly ordered: number
  readonly arrived: number
  /** Still to come: always more than 0. */
  readonly left: number
  readonly orderedOn: string
}

/** The orders that have not arrived whole, the oldest first. */
export function onTheWay(
  orders: readonly Order[],
  movements: readonly MovementRow[],
): readonly OnTheWay[] {
  if (orders.length === 0) return []
  const byItem = new Map(orders.map((o) => [o.itemCode, o]))
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  const arrived = new Map<string, number>()
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ADD || m.source.kind !== 'receipt' || reversed.has(m.id)) continue
    const order = byItem.get(m.itemCode)
    if (!order || m.businessDate < order.orderedOn) continue
    if (toMillis(m.postedAt) <= toMillis(order.savedAt)) continue
    arrived.set(m.itemCode, (arrived.get(m.itemCode) ?? 0) + m.qty)
  }
  return orders
    .map((o) => {
      const came = arrived.get(o.itemCode) ?? 0
      return {
        itemCode: o.itemCode,
        ordered: o.qty,
        arrived: came,
        left: o.qty - came,
        orderedOn: o.orderedOn,
      }
    })
    .filter((o) => o.left > 0)
    .sort((a, b) => a.orderedOn.localeCompare(b.orderedOn) || a.itemCode.localeCompare(b.itemCode))
}

/** Whole days between two `YYYY-MM-DD` days. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
