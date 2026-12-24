/**
 * What was asked of the suppliers and has not come yet. An item has one order: how many pieces are
 * on the way, and since when. Nothing marks it as arrived; the receipts posted after it do.
 */
import { z } from 'zod'
import type { MovementRow } from './entry'
import { normalizeNo } from './receipt'
import { MOVEMENT_TYPES } from './types'

export const MAX_ORDER_QTY = 99_999
/** The rules take no more in `known`; the store never sees as many receipts within one order. */
export const MAX_KNOWN = 500

export const orderSchema = z.object({
  itemCode: z.string().min(1),
  qty: z.number().int().min(1).max(MAX_ORDER_QTY),
  /** The day it was asked for, `YYYY-MM-DD`. */
  orderedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /**
   * The receipts dated on that day or later that were there when it was written down and are not of
   * this order. Told by name, not by clocks: a device can be offline for days.
   */
  known: z.array(z.string()).max(MAX_KNOWN),
})
export type Order = z.infer<typeof orderSchema>

/**
 * An order that is over, kept when the item is asked for again or when the company will not bring
 * the rest: how long a company takes is read from it and from the receipts. It moves no stock.
 */
export const pastOrderSchema = orderSchema.extend({
  id: z.string().min(1),
  /** The day it was put away: a receipt dated later is not of it. */
  closedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** The company did not bring all of it, and will not. */
  gaveUp: z.boolean(),
})
export type PastOrder = z.infer<typeof pastOrderSchema>

/** One per item and day of asking, so two devices that put it away write the same one. */
export const pastOrderId = (order: Pick<Order, 'itemCode' | 'orderedOn'>): string =>
  `${order.itemCode}_${order.orderedOn}`

export const putAway = (order: Order, today: string, gaveUp: boolean): PastOrder => ({
  ...order,
  id: pastOrderId(order),
  closedOn: today,
  gaveUp,
})

/** What the person says: this many are still to come, asked for on this day. */
export interface StillToCome {
  readonly itemCode: string
  readonly left: number
  readonly orderedOn: string
}

export interface OnTheWay extends StillToCome {
  readonly ordered: number
  readonly arrived: number
}

type Receipt = MovementRow & { readonly source: { readonly kind: 'receipt'; readonly id: string } }

const isReceipt = (m: MovementRow): m is Receipt =>
  m.type === MOVEMENT_TYPES.ADD && m.source.kind === 'receipt' && m.source.id !== null

interface Cancelled {
  readonly id: string
  readonly number: string
  readonly day: string
  readonly cancelledOn: string
}

/** Every cancelled receipt, whatever its items: a copy may correct the item itself. */
function cancelledReceipts(movements: readonly MovementRow[]): readonly Cancelled[] {
  const cancelledOn = new Map(
    movements.flatMap((m) => (m.reverses === null ? [] : [[m.reverses, m.businessDate]])),
  )
  if (cancelledOn.size === 0) return []
  return movements.filter(isReceipt).flatMap((m) => {
    const on = cancelledOn.get(m.id)
    return on === undefined
      ? []
      : [
          {
            id: m.source.id,
            number: normalizeNo(m.docNumber ?? ''),
            day: m.businessDate,
            cancelledOn: on,
          },
        ]
  })
}

/** The receipts of an order's item, out of the movements of that item: its own, and the others. */
function sortReceipts(
  order: Omit<Order, 'qty'>,
  ofItem: readonly MovementRow[],
  cancelled: readonly Cancelled[],
): { readonly arrivals: readonly Receipt[]; readonly others: readonly Receipt[] } {
  const known = new Set(order.known)
  const gone = new Set(cancelled.map((c) => c.id))
  // A receipt cancelled and posted again corrected keeps its delivery number: the copy brought
  // nothing new, so it is of this order only if the first one was.
  const corrected = new Set(
    cancelled
      .filter((c) => c.number !== '' && c.cancelledOn >= order.orderedOn)
      .filter((c) => c.day < order.orderedOn || known.has(c.id))
      .map((c) => c.number),
  )
  const isOther = (m: Receipt): boolean =>
    m.businessDate < order.orderedOn ||
    known.has(m.source.id) ||
    corrected.has(normalizeNo(m.docNumber ?? ''))
  const receipts = ofItem.filter(isReceipt)
  return {
    arrivals: receipts.filter((m) => !isOther(m) && !gone.has(m.source.id)),
    others: receipts.filter(isOther),
  }
}

const pieces = (movements: readonly MovementRow[]): number =>
  movements.reduce((n, m) => n + m.qty, 0)

/** Each order with the movements of the standing receipts that count for it. */
export function withArrivals<T extends Order>(
  orders: readonly T[],
  movements: readonly MovementRow[],
): readonly { readonly order: T; readonly arrivals: readonly MovementRow[] }[] {
  if (orders.length === 0) return []
  const byItem = new Map<string, MovementRow[]>(orders.map((o) => [o.itemCode, []]))
  for (const m of movements) byItem.get(m.itemCode)?.push(m)
  const cancelled = cancelledReceipts(movements)
  return orders.map((order) => ({
    order,
    arrivals: sortReceipts(order, byItem.get(order.itemCode) ?? [], cancelled).arrivals,
  }))
}

/** The orders that have not arrived whole, the oldest first. */
export function onTheWay(
  orders: readonly Order[],
  movements: readonly MovementRow[],
): readonly OnTheWay[] {
  return withArrivals(orders, movements)
    .map(({ order: o, arrivals }) => {
      const arrived = pieces(arrivals)
      return {
        itemCode: o.itemCode,
        ordered: o.qty,
        arrived,
        left: o.qty - arrived,
        orderedOn: o.orderedOn,
      }
    })
    .filter((o) => o.left > 0)
    .sort((a, b) => a.orderedOn.localeCompare(b.orderedOn) || a.itemCode.localeCompare(b.itemCode))
}

/**
 * The order to keep for what is still to come. What arrived of the item's open order stays part of
 * it, so cancelling one of those receipts still puts its pieces back.
 */
export function orderFor(
  { itemCode, left, orderedOn }: StillToCome,
  orders: readonly Order[],
  movements: readonly MovementRow[],
): Order {
  const ofItem = movements.filter((m) => m.itemCode === itemCode)
  const cancelled = cancelledReceipts(movements)
  const before = orders.find((o) => o.itemCode === itemCode)
  const open = before && onTheWay([before], movements).length > 0 ? before : undefined
  const others = open ? sortReceipts(open, ofItem, cancelled).others : ofItem.filter(isReceipt)
  const since = (m: Receipt): boolean => m.businessDate >= orderedOn
  // Receipts of other items too: one may be corrected later to name this item.
  const kept = new Set(open?.known)
  const elsewhere = movements
    .filter(isReceipt)
    .filter((m) => m.itemCode !== itemCode && since(m) && (!open || kept.has(m.source.id)))
  const known = [...new Set([...elsewhere, ...others.filter(since)].map((m) => m.source.id))].slice(
    -MAX_KNOWN,
  )
  // Counted as the new order will count them, so what was typed is what it shows.
  const { arrivals } = sortReceipts({ itemCode, orderedOn, known }, ofItem, cancelled)
  return { itemCode, qty: Math.min(MAX_ORDER_QTY, left + pieces(arrivals)), orderedOn, known }
}

/** The orders that came whole and that `next` is about to take the place of. */
export function replacedOrders(
  next: readonly Pick<Order, 'itemCode'>[],
  orders: readonly Order[],
  movements: readonly MovementRow[],
  today: string,
): readonly PastOrder[] {
  const codes = new Set(next.map((o) => o.itemCode))
  const before = orders.filter((o) => codes.has(o.itemCode))
  const open = new Set(onTheWay(before, movements).map((o) => o.itemCode))
  return before.filter((o) => !open.has(o.itemCode)).map((o) => putAway(o, today, false))
}

/** An order with nothing promised about its day is late after this long. */
export const LATE_ORDER_DAYS = 14

/** Those still on the way that were asked for too long ago, the oldest first. */
export const lateOrders = (coming: readonly OnTheWay[], today: string): readonly OnTheWay[] =>
  coming.filter((o) => daysBetween(o.orderedOn, today) >= LATE_ORDER_DAYS)

/** Whole days between two `YYYY-MM-DD` days. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
