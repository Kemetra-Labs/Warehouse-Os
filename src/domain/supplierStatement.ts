/**
 * كشف حساب الشركة: what a company's invoices said in a period against what was counted, and the
 * value of what was short. Read from the posted receipts: the workbook kept no invoiced quantity.
 */
import type { ReceiptRow } from './entry'
import { lineTotalMinor } from './money'
import { namesByUse } from './recentNames'
import { nameKey } from './search'
import type { ReceiptLine } from './types'

export const NO_SUPPLIER = 'من غير شركة'

/** Pieces, and their value at the invoice's price. */
export interface Delivered {
  readonly invoiced: number
  readonly counted: number
  /** Short and over are kept apart: a piece too many of one item does not pay for another. */
  readonly short: number
  readonly over: number
  readonly invoicedMinor: number
  readonly shortMinor: number
  readonly overMinor: number
}

export interface SupplierReceipt extends Delivered {
  readonly id: string
  readonly day: string
  readonly deliveryNo: string
  readonly invoiceNo: string
}

/** A line whose count is not what the invoice says. */
export interface Difference extends Delivered {
  readonly receiptId: string
  readonly n: number
  readonly day: string
  readonly deliveryNo: string
  readonly invoiceNo: string
  readonly itemCode: string
  readonly priceMinor: number
  readonly reason: string
}

export interface SupplierStatement extends Delivered {
  /** As it is compared: see `supplierKey`. */
  readonly key: string
  /** As it was written most often. */
  readonly name: string
  /** The other ways it was written in the period. */
  readonly spellings: readonly string[]
  /** The oldest first, as on an account. */
  readonly receipts: readonly SupplierReceipt[]
  readonly differences: readonly Difference[]
}

export const supplierKey = (name: string): string => nameKey(name) || nameKey(NO_SUPPLIER)

const NOTHING: Delivered = {
  invoiced: 0,
  counted: 0,
  short: 0,
  over: 0,
  invoicedMinor: 0,
  shortMinor: 0,
  overMinor: 0,
}

export const totalDelivered = (rows: readonly Delivered[]): Delivered =>
  rows.reduce(
    (a, b) => ({
      invoiced: a.invoiced + b.invoiced,
      counted: a.counted + b.counted,
      short: a.short + b.short,
      over: a.over + b.over,
      invoicedMinor: a.invoicedMinor + b.invoicedMinor,
      shortMinor: a.shortMinor + b.shortMinor,
      overMinor: a.overMinor + b.overMinor,
    }),
    NOTHING,
  )

function deliveredOf(line: ReceiptLine): Delivered {
  const short = Math.max(0, line.invoicedQty - line.countedQty)
  const over = Math.max(0, line.countedQty - line.invoicedQty)
  return {
    invoiced: line.invoicedQty,
    counted: line.countedQty,
    short,
    over,
    invoicedMinor: lineTotalMinor(line.invoicedQty, line.priceMinor),
    shortMinor: lineTotalMinor(short, line.priceMinor),
    overMinor: lineTotalMinor(over, line.priceMinor),
  }
}

function differencesOf(r: ReceiptRow): Difference[] {
  return r.lines
    .filter((l) => l.itemCode !== null && l.countedQty !== l.invoicedQty)
    .map((l) => ({
      ...deliveredOf(l),
      receiptId: r.id,
      n: l.n,
      day: r.businessDate,
      deliveryNo: r.deliveryNo.trim(),
      invoiceNo: r.invoiceNo.trim(),
      itemCode: l.itemCode ?? '',
      priceMinor: l.priceMinor,
      reason: l.diffReason?.trim() ?? '',
    }))
}

export interface SupplierInput {
  readonly receipts: readonly ReceiptRow[]
  /** `YYYY-MM-DD`, both included: the days of the receipts. */
  readonly from: string
  readonly to: string
}

/** One statement per company with a posted receipt in the period, by name. */
export function supplierStatements({ receipts, from, to }: SupplierInput): SupplierStatement[] {
  const groups = new Map<string, ReceiptRow[]>()
  for (const r of receipts) {
    if (r.status !== 'posted') continue
    const key = supplierKey(r.supplier)
    const known = groups.get(key)
    if (known) known.push(r)
    else groups.set(key, [r])
  }
  const written = (r: ReceiptRow): string => (nameKey(r.supplier) ? r.supplier.trim() : NO_SUPPLIER)
  return [...groups]
    .flatMap(([key, all]): SupplierStatement[] => {
      const own = all
        .filter((r) => r.businessDate >= from && r.businessDate <= to)
        .sort(
          (a, b) =>
            a.businessDate.localeCompare(b.businessDate) ||
            a.deliveryNo.localeCompare(b.deliveryNo) ||
            a.id.localeCompare(b.id),
        )
      if (own.length === 0) return []
      const [name = NO_SUPPLIER] = namesByUse(all.map(written))
      const rows = own.map((r): SupplierReceipt => ({
        id: r.id,
        day: r.businessDate,
        deliveryNo: r.deliveryNo.trim(),
        invoiceNo: r.invoiceNo.trim(),
        ...totalDelivered(r.lines.map(deliveredOf)),
      }))
      return [
        {
          key,
          name,
          spellings: namesByUse(own.map(written)).filter((n) => n !== name),
          receipts: rows,
          differences: own.flatMap(differencesOf),
          ...totalDelivered(rows),
        },
      ]
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
}
