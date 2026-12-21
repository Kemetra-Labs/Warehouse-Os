import type { BatchBalance } from './ledger'
import type { IssuedLine } from './types'

/**
 * What the issue rules need from the ledger. Issuing is by item and quantity only: the store does
 * not record which batch left, so only the item total matters here. Batches stay in the ledger
 * for receipts, documents and the stock count.
 */
export interface StockView {
  batches(itemCode: string): readonly BatchBalance[]
}

export function balanceOf(stock: StockView, itemCode: string): number {
  return stock.batches(itemCode).reduce((sum, b) => sum + b.balance, 0)
}

type TakenLine = Pick<IssuedLine, 'itemCode' | 'qty'>

/** The stock of an item that no line of this issue has claimed yet. */
export function availableOf(
  stock: StockView,
  itemCode: string,
  lines: readonly TakenLine[],
): number {
  const taken = lines.filter((l) => l.itemCode === itemCode).reduce((sum, l) => sum + l.qty, 0)
  return Math.max(0, balanceOf(stock, itemCode) - taken)
}

/**
 * How much of `wanted` an item can give from `free` stock. With `allowOverflow` (a reason was
 * given) the whole quantity is issued, beyond the balance.
 */
export function takeQty(free: number, wanted: number, allowOverflow: boolean): number {
  return allowOverflow ? wanted : Math.min(wanted, free)
}

/**
 * FR-044 / post rule 2: issued quantity is summed per item across every line of the issue,
 * substitutes included. The numbers of the lines whose item goes beyond its balance; each of
 * them needs a reason.
 */
export function linesNeedingReason(lines: readonly IssuedLine[], stock: StockView): Set<number> {
  const perItem = new Map<string, number>()
  for (const l of lines) perItem.set(l.itemCode, (perItem.get(l.itemCode) ?? 0) + l.qty)
  const over = new Set(
    [...perItem].filter(([code, qty]) => qty > balanceOf(stock, code)).map(([code]) => code),
  )
  return new Set(lines.filter((l) => over.has(l.itemCode)).map((l) => l.n))
}
