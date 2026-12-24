/**
 * التزام الشركات: how long each company takes to bring what was asked of it, and how much of its
 * invoices was missing. The days are read from the orders written down (the open ones and those put
 * away) against the receipts that came for them, so only what was recorded as ordered is timed.
 */
import type { MovementRow, ReceiptRow } from './entry'
import { daysBetween, pastOrderId, withArrivals, type Order, type PastOrder } from './orders'
import { NO_SUPPLIER, supplierKey, supplierStatements } from './supplierStatement'
import type { Item } from './types'

export interface DeliveryInput {
  /** The items, for whom an order that did not come was asked of. */
  readonly items: readonly Pick<Item, 'code' | 'supplier'>[]
  readonly orders: readonly Order[]
  readonly past: readonly PastOrder[]
  readonly movements: readonly MovementRow[]
  /** `YYYY-MM-DD`: orders asked for, and receipts dated, on this day or later. */
  readonly from: string
}

interface Asked {
  readonly company: string
  readonly itemCode: string
  readonly orderedOn: string
}

/** One item of an order that came whole, and the days until this company's last piece of it. */
export interface Arrived extends Asked {
  readonly days: number
}

/** One item of an order with pieces that did not come. */
export interface NotCome extends Asked {
  readonly left: number
}

export interface Deliveries {
  readonly arrived: readonly Arrived[]
  /** Still on the way. */
  readonly waiting: readonly NotCome[]
  /** The company will not bring the rest. */
  readonly gaveUp: readonly NotCome[]
}

type AnyOrder = Order | PastOrder

/**
 * Each order with what came for it. A receipt is of one order of its item: on the day one is put
 * away and the next asked for, both could take it, and it is the next one's.
 */
function ownArrivals(orders: readonly AnyOrder[], movements: readonly MovementRow[]) {
  const taken = new Set<string>()
  return [...withArrivals(orders, movements)]
    .sort((a, b) => b.order.orderedOn.localeCompare(a.order.orderedOn))
    .map(({ order, arrivals }) => {
      const until = 'closedOn' in order ? order.closedOn : '9999'
      const own = arrivals.filter((m) => m.businessDate <= until && !taken.has(m.id))
      for (const m of own) taken.add(m.id)
      return { order, arrivals: own }
    })
}

/** The arrivals that filled an order, the earliest first, and what they left of it. */
function filledBy(order: AnyOrder, arrivals: readonly MovementRow[]) {
  let left = order.qty
  const used: MovementRow[] = []
  const inOrder = [...arrivals].sort((a, b) => a.businessDate.localeCompare(b.businessDate))
  for (const m of inOrder) {
    if (left <= 0) break
    used.push(m)
    left -= m.qty
  }
  return { used, left: Math.max(0, left) }
}

/** What came of every order asked for since `from`, by the company that brought it. */
export function deliveriesOf(input: DeliveryInput): Deliveries {
  const { items, orders, past, movements, from } = input
  const companyOf = new Map(items.map((i) => [i.code, i.supplier.trim()]))
  const kept = new Set(orders.map(pastOrderId))
  const all: readonly AnyOrder[] = [
    ...orders,
    // The same order both open and put away is an open one: it was asked for again that day.
    ...past.filter((o) => !kept.has(o.id)),
  ]
  const arrived: Arrived[] = []
  const waiting: NotCome[] = []
  const gaveUp: NotCome[] = []
  for (const { order, arrivals } of ownArrivals(all, movements)) {
    const { itemCode, orderedOn } = order
    if (orderedOn < from) continue
    const { used, left } = filledBy(order, arrivals)
    if (left > 0) {
      const row = { company: companyOf.get(itemCode) ?? '', itemCode, orderedOn, left }
      if (!('gaveUp' in order)) waiting.push(row)
      else if (order.gaveUp) gaveUp.push(row)
      // One that had come whole, and whose receipt was cancelled since, says nothing.
      continue
    }
    const last = new Map<string, { readonly company: string; readonly day: string }>()
    for (const m of used) {
      const company = m.supplier?.trim() ?? ''
      last.set(supplierKey(company), { company, day: m.businessDate })
    }
    for (const { company, day } of last.values()) {
      arrived.push({ company, itemCode, orderedOn, days: daysBetween(orderedOn, day) })
    }
  }
  return { arrived, waiting, gaveUp }
}

/** At least half came within this many days. Null for none. */
export function usualDays(arrived: readonly Pick<Arrived, 'days'>[]): number | null {
  const days = arrived.map((a) => a.days).sort((a, b) => a - b)
  return days[Math.floor(days.length / 2)] ?? null
}

const byCompany = <T extends { readonly company: string }>(
  rows: readonly T[],
): ReadonlyMap<string, readonly T[]> => {
  const out = new Map<string, T[]>()
  for (const row of rows) {
    const key = supplierKey(row.company)
    const own = out.get(key)
    if (own) own.push(row)
    else out.set(key, [row])
  }
  return out
}

/** The usual days of each company that brought something ordered, by its `supplierKey`. */
export const usualDaysByCompany = (arrived: readonly Arrived[]): ReadonlyMap<string, number> =>
  new Map([...byCompany(arrived)].map(([key, own]) => [key, usualDays(own) ?? 0]))

export interface CompanyDelivery {
  /** As `supplierKey` has it. */
  readonly key: string
  readonly name: string
  /** Items of orders that came whole. */
  readonly arrived: number
  readonly usualDays: number | null
  readonly slowestDays: number | null
  /** Items still on the way, and the days the oldest of them has waited. */
  readonly waiting: number
  readonly waitedDays: number | null
  /** Items the company never completed, and the pieces they lacked. */
  readonly gaveUp: number
  readonly gaveUpPieces: number
  /** Pieces on its invoices, and those of them the count did not find. */
  readonly invoiced: number
  readonly short: number
  /** With one decimal; null with nothing invoiced. */
  readonly shortPercent: number | null
}

/** One row per company that was asked for something or brought something since `from`, by name. */
export function companyDeliveries(
  input: DeliveryInput & { readonly receipts: readonly ReceiptRow[]; readonly today: string },
): readonly CompanyDelivery[] {
  const { receipts, from, today } = input
  const deliveries = deliveriesOf(input)
  const arrived = byCompany(deliveries.arrived)
  const waiting = byCompany(deliveries.waiting)
  const gaveUp = byCompany(deliveries.gaveUp)
  const invoices = new Map(supplierStatements({ receipts, from, to: today }).map((s) => [s.key, s]))
  const keys = new Set([...invoices.keys(), ...arrived.keys(), ...waiting.keys(), ...gaveUp.keys()])
  return [...keys]
    .map((key): CompanyDelivery => {
      const came = arrived.get(key) ?? []
      const late = waiting.get(key) ?? []
      const lost = gaveUp.get(key) ?? []
      const { name, invoiced = 0, short = 0 } = invoices.get(key) ?? {}
      const written = [...came, ...late, ...lost][0]?.company
      return {
        key,
        name: name ?? (written || NO_SUPPLIER),
        arrived: came.length,
        usualDays: usualDays(came),
        slowestDays: came.length === 0 ? null : Math.max(...came.map((a) => a.days)),
        waiting: late.length,
        waitedDays:
          late.length === 0 ? null : Math.max(...late.map((w) => daysBetween(w.orderedOn, today))),
        gaveUp: lost.length,
        gaveUpPieces: lost.reduce((n, l) => n + l.left, 0),
        invoiced,
        short,
        shortPercent: invoiced === 0 ? null : Math.round((short / invoiced) * 1000) / 10,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
}
