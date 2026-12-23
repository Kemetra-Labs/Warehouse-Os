/**
 * What was asked of the suppliers and has not come yet. An item has one order: how many pieces are
 * on the way, and since when. Nothing marks it as arrived; the receipts posted after it do.
 */
import { z } from 'zod'
import type { MovementRow } from './entry'
import { MOVEMENT_TYPES } from './types'

export const MAX_ORDER_QTY = 99_999
/** The rules take no more in `known`; one item never sees as many receipts within one order. */
export const MAX_KNOWN = 500

export const orderSchema = z.object({
  itemCode: z.string().min(1),
  qty: z.number().int().min(1).max(MAX_ORDER_QTY),
  /** The day it was asked for, `YYYY-MM-DD`. */
  orderedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /**
   * The receipts of the item, dated on that day or later, that were there when it was written down
   * and are not of this order. Told by name, not by clocks: a device can be offline for days.
   */
  known: z.array(z.string()).max(MAX_KNOWN),
})
export type Order = z.infer<typeof orderSchema>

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

const deliveryOf = (m: MovementRow): string | null =>
  m.docNumber === null ? null : `${m.supplier ?? ''}\n${m.docNumber}`

/** The receipts of an order's item, out of the movements of that item: its own, and the others. */
function sortReceipts(
  order: Order,
  ofItem: readonly MovementRow[],
): { readonly arrivals: readonly Receipt[]; readonly others: readonly Receipt[] } {
  const known = new Set(order.known)
  const cancelledOn = new Map(
    ofItem.flatMap((m) => (m.reverses === null ? [] : [[m.reverses, m.businessDate]])),
  )
  const receipts = ofItem.filter(isReceipt)
  const older = (m: Receipt): boolean => m.businessDate < order.orderedOn || known.has(m.source.id)
  // A receipt cancelled and posted again corrected keeps its delivery number: the copy brought
  // nothing new, so it is of this order only if the first one was.
  const corrected = new Set(
    receipts
      .filter((m) => older(m) && (cancelledOn.get(m.id) ?? '') >= order.orderedOn)
      .flatMap((m) => deliveryOf(m) ?? []),
  )
  const isOther = (m: Receipt): boolean => older(m) || corrected.has(deliveryOf(m) ?? '')
  return {
    arrivals: receipts.filter((m) => !isOther(m) && !cancelledOn.has(m.id)),
    others: receipts.filter(isOther),
  }
}

const pieces = (movements: readonly MovementRow[]): number =>
  movements.reduce((n, m) => n + m.qty, 0)

/** The orders that have not arrived whole, the oldest first. */
export function onTheWay(
  orders: readonly Order[],
  movements: readonly MovementRow[],
): readonly OnTheWay[] {
  if (orders.length === 0) return []
  const byItem = new Map<string, MovementRow[]>(orders.map((o) => [o.itemCode, []]))
  for (const m of movements) byItem.get(m.itemCode)?.push(m)
  return orders
    .map((o) => {
      const arrived = pieces(sortReceipts(o, byItem.get(o.itemCode) ?? []).arrivals)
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
  const open = orders.find((o) => o.itemCode === itemCode && onTheWay([o], ofItem).length > 0)
  const { arrivals, others } = open
    ? sortReceipts(open, ofItem)
    : { arrivals: [], others: ofItem.filter(isReceipt) }
  const since = (m: MovementRow): boolean => m.businessDate >= orderedOn
  return {
    itemCode,
    qty: Math.min(MAX_ORDER_QTY, left + pieces(arrivals.filter(since))),
    orderedOn,
    known: [...new Set(others.filter(since).map((m) => m.source.id))].slice(-MAX_KNOWN),
  }
}

/** Whole days between two `YYYY-MM-DD` days. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
