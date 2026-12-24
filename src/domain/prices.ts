/**
 * What an item cost over time, read from the receipts: nothing else is kept. The price in use is
 * told by `pricesInUse`, and the last point here is always that price.
 */
import { cairoToday, toMillis } from './dates'
import type { MovementRow } from './entry'
import { nameKey } from './search'
import { MOVEMENT_TYPES, type Item, type Receipt } from './types'

export interface PricePoint {
  readonly priceMinor: number
  /** The day it came into use; null for the price the item had before its first receipt. */
  readonly day: string | null
  readonly how: 'start' | 'receipt' | 'manual'
  readonly supplier: string
  readonly receiptId: string | null
}

interface Stamped extends PricePoint {
  readonly day: string
  readonly ms: number
}

/** What an item cost before a receipt, as the receipt kept it; null when it kept nothing. */
export type PriceBeforeReceipt = (receiptId: string, itemCode: string) => number | null

export function pricesBeforeReceipts(
  receipts: readonly (Pick<Receipt, 'lines'> & { readonly id: string })[],
): PriceBeforeReceipt {
  const byId = new Map(receipts.map((r) => [r.id, r]))
  return (id, code) => byId.get(id)?.lines.find((l) => l.itemCode === code)?.prevPriceMinor || null
}

/** The last price seen on a movement before the first change: what the item cost until then. */
function priceBefore(
  first: Stamped,
  ofItem: readonly MovementRow[],
  reversed: ReadonlySet<string>,
): number | null {
  const older = ofItem
    .filter((m) => m.businessDate <= first.day && toMillis(m.postedAt) < first.ms)
    .filter((m) => m.reverses === null && !(m.source.kind === 'manual' && m.source.id !== null))
  // What was issued while a receipt cancelled later stood carries its mistyped price.
  const mistyped = new Set(older.filter((m) => reversed.has(m.id)).map((m) => m.priceMinor))
  return (
    older
      .filter((m) => m.source.kind !== 'receipt' && !mistyped.has(m.priceMinor))
      .sort(
        (a, b) =>
          a.businessDate.localeCompare(b.businessDate) ||
          toMillis(a.postedAt) - toMillis(b.postedAt),
      )
      .at(-1)?.priceMinor ?? null
  )
}

/**
 * The prices of one item, the oldest first, each different from the one before it. Cancelled
 * receipts are left out. Of the prices written by hand only the last is known.
 * `item` is the stored one, with its own price and when it was set.
 */
export function priceTrail(
  item: Item,
  ofItem: readonly MovementRow[],
  beforeReceipt: PriceBeforeReceipt = () => null,
): readonly PricePoint[] {
  const reversed = new Set(ofItem.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  const points = ofItem.flatMap((m): Stamped[] =>
    m.type !== MOVEMENT_TYPES.ADD || m.source.kind !== 'receipt' || reversed.has(m.id)
      ? []
      : [
          {
            priceMinor: m.priceMinor,
            day: m.businessDate,
            ms: toMillis(m.postedAt),
            how: 'receipt',
            supplier: m.supplier ?? '',
            receiptId: m.source.id,
          },
        ],
  )
  const setMs = toMillis(item.priceSetAt)
  if (setMs > 0) {
    // First, so that it stands over a receipt of the same instant, as in `pricesInUse`.
    points.unshift({
      priceMinor: item.priceMinor,
      day: cairoToday(new Date(setMs)),
      ms: setMs,
      how: 'manual',
      supplier: '',
      receiptId: null,
    })
  }
  points.sort((a, b) => a.day.localeCompare(b.day) || a.ms - b.ms)
  const first = points[0]
  // Never set by hand, the item's own price is the one it came with.
  const start =
    first && setMs > 0
      ? ((first.receiptId === null ? null : beforeReceipt(first.receiptId, item.code)) ??
        priceBefore(first, ofItem, reversed))
      : item.priceMinor
  const trail: PricePoint[] =
    start === null || start === 0
      ? []
      : [{ priceMinor: start, day: null, how: 'start', supplier: '', receiptId: null }]
  let last: Stamped | null = null
  for (const p of points) {
    // Two lines of one receipt with two prices: the first is the one in use.
    if (last?.day === p.day && last.ms === p.ms) continue
    last = p
    if (trail.at(-1)?.priceMinor === p.priceMinor) continue
    const { ms: _ms, ...point } = p
    trail.push(point)
  }
  return trail
}

/** How much dearer, in percent with one decimal; null from a price of nothing. */
export const percentChange = (before: number, now: number): number | null =>
  before <= 0 ? null : Math.round(((now - before) / before) * 1000) / 10

export interface PriceChange {
  readonly item: Item
  readonly before: number
  readonly now: number
  readonly percent: number | null
  /** The last change, and who sold it. */
  readonly day: string
  readonly supplier: string
  readonly how: PricePoint['how']
  /** How many times it changed in the period. */
  readonly times: number
}

/** Items that cost something else than they did before `from`, the biggest rise first. */
export function priceChanges(
  items: readonly Item[],
  movements: readonly MovementRow[],
  from: string,
  beforeReceipt?: PriceBeforeReceipt,
): readonly PriceChange[] {
  const byItem = new Map<string, MovementRow[]>()
  for (const m of movements) {
    const own = byItem.get(m.itemCode)
    if (own) own.push(m)
    else byItem.set(m.itemCode, [m])
  }
  return items
    .flatMap((item): PriceChange[] => {
      const trail = priceTrail(item, byItem.get(item.code) ?? [], beforeReceipt)
      const within = trail.filter((p) => p.day !== null && p.day >= from)
      // With no price from before the period, the first one known is what it is compared with.
      const before = trail.filter((p) => p.day === null || p.day < from).at(-1) ?? within[0]
      const now = within.at(-1)
      if (!before || !now?.day || before.priceMinor === now.priceMinor) return []
      return [
        {
          item,
          before: before.priceMinor,
          now: now.priceMinor,
          percent: percentChange(before.priceMinor, now.priceMinor),
          day: now.day,
          supplier: now.supplier,
          how: now.how,
          times: within.filter((p) => p !== before).length,
        },
      ]
    })
    .sort((a, b) => (b.percent ?? Infinity) - (a.percent ?? Infinity) || a.item.page - b.item.page)
}

/** What one company last asked for an item. */
export interface CompanyPrice {
  /** As `supplierKey` has it. */
  readonly key: string
  readonly name: string
  readonly priceMinor: number
  /** The day of the receipt it was paid on. */
  readonly day: string
  readonly receiptId: string
}

/**
 * The last price of each company for each item, the cheapest first, from the standing receipts. A
 * receipt with no company or no price says nothing. The workbook's rows carry the item's own price,
 * not the company's, so they are left out.
 */
export function companyPrices(
  movements: readonly MovementRow[],
): ReadonlyMap<string, readonly CompanyPrice[]> {
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  const latest = new Map<string, Map<string, CompanyPrice & { readonly ms: number }>>()
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ADD || m.source.kind !== 'receipt' || m.source.id === null)
      continue
    const name = m.supplier?.trim() ?? ''
    const key = nameKey(name)
    if (key === '' || m.priceMinor <= 0 || reversed.has(m.id)) continue
    const ms = toMillis(m.postedAt)
    const ofItem = latest.get(m.itemCode) ?? new Map<string, CompanyPrice & { ms: number }>()
    latest.set(m.itemCode, ofItem)
    const known = ofItem.get(key)
    // Two lines of one receipt with two prices: the first stands, as in `pricesInUse`.
    if (known && (known.day > m.businessDate || (known.day === m.businessDate && known.ms >= ms)))
      continue
    ofItem.set(key, {
      key,
      name,
      priceMinor: m.priceMinor,
      day: m.businessDate,
      receiptId: m.source.id,
      ms,
    })
  }
  return new Map(
    [...latest].map(([code, ofItem]) => [
      code,
      [...ofItem.values()]
        .map(({ ms: _ms, ...price }) => price)
        .sort((a, b) => a.priceMinor - b.priceMinor || b.day.localeCompare(a.day)),
    ]),
  )
}

/** The same day `months` earlier, or the last of that month when it is shorter. */
export function monthsBefore(day: string, months: number): string {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m - months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, lastDay))).toISOString().slice(0, 10)
}
