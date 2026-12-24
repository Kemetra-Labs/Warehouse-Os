/**
 * متابعة الناقص: every piece an invoice charged and the count did not find, until the company brings
 * it, takes it off the bill, or the store gives it up. The shortage is read from the posted
 * receipts. What closes it is written down as settlements, and none of them moves stock: pieces
 * that do arrive are received like any others.
 */
import { z } from 'zod'
import { isRealDay } from './dates'
import type { ReceiptRow } from './entry'
import { normalizeNo, repeatedDeliveries } from './receipt'
import { supplierKey } from './supplierStatement'
import { DATE_PATTERN } from './types'

export const SETTLEMENT_KINDS = ['came', 'credit', 'dropped'] as const
export type SettlementKind = (typeof SETTLEMENT_KINDS)[number]
export const MAX_SETTLEMENT_REF = 100

export const settlementSchema = z.object({
  id: z.string().min(1),
  /** The receipt that was short, and the item of it. */
  receiptId: z.string().min(1),
  itemCode: z.string().min(1),
  /** The company and delivery as written then: a corrected copy of the receipt is found by them. */
  supplier: z.string(),
  deliveryNo: z.string(),
  kind: z.enum(SETTLEMENT_KINDS),
  qty: z.number().int().min(1),
  day: z.string().regex(DATE_PATTERN),
  /** came: the receipt that brought them. credit: the note's number. dropped: the reason. */
  ref: z.string().min(1).max(MAX_SETTLEMENT_REF),
})
export type Settlement = z.infer<typeof settlementSchema>

export interface AppliedSettlement extends Settlement {
  /** The receipt that brought the pieces was cancelled since: it closes nothing. */
  readonly void: boolean
  /** came: its receipt closed more pieces than it holds, as two devices with no network can. */
  readonly overdrawn: boolean
}

export interface Shortage {
  readonly key: string
  readonly receiptId: string
  readonly itemCode: string
  readonly supplier: string
  readonly companyKey: string
  readonly deliveryNo: string
  readonly invoiceNo: string
  /** The day of the receipt that was short. */
  readonly day: string
  readonly short: number
  readonly shortMinor: number
  readonly settled: number
  readonly remaining: number
  /** The value of what remains, at the invoice's price. */
  readonly remainingMinor: number
  /** The oldest first. */
  readonly settlements: readonly AppliedSettlement[]
}

const keyOf = (receiptId: string, itemCode: string): string => `${receiptId}|${itemCode}`
const paperKey = (supplier: string, deliveryNo: string, itemCode: string): string | null =>
  normalizeNo(deliveryNo) === ''
    ? null
    : `${supplierKey(supplier)}|${normalizeNo(deliveryNo)}|${itemCode}`

interface Short {
  readonly receipt: ReceiptRow
  readonly itemCode: string
  short: number
  shortMinor: number
}

const piecesOn = (r: ReceiptRow, itemCode: string): number =>
  r.lines.reduce((n, l) => n + (l.itemCode === itemCode ? l.countedQty : 0), 0)

/** Every shortage of a posted receipt with what was written against it, the oldest first. */
export function followShortages(
  receipts: readonly ReceiptRow[],
  settlements: readonly Settlement[],
): Shortage[] {
  const posted = receipts
    .filter((r) => r.status === 'posted')
    .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.id.localeCompare(b.id))
  const postedIds = new Set(posted.map((r) => r.id))
  const shorts = new Map<string, Short>()
  const byPaper = new Map<string, string>()
  for (const receipt of posted) {
    for (const l of receipt.lines) {
      const short = l.invoicedQty - l.countedQty
      if (l.itemCode === null || short <= 0) continue
      const key = keyOf(receipt.id, l.itemCode)
      const sum = shorts.get(key) ?? { receipt, itemCode: l.itemCode, short: 0, shortMinor: 0 }
      sum.short += short
      sum.shortMinor += short * l.priceMinor
      shorts.set(key, sum)
      const paper = paperKey(receipt.supplier, receipt.deliveryNo, l.itemCode)
      if (paper !== null && !byPaper.has(paper)) byPaper.set(paper, key)
    }
  }
  const own = new Map<string, AppliedSettlement[]>()
  for (const s of settlements) {
    let key: string | undefined = keyOf(s.receiptId, s.itemCode)
    // Its receipt was cancelled: the corrected copy takes it, by the company and delivery number.
    if (!postedIds.has(s.receiptId)) {
      const paper = paperKey(s.supplier, s.deliveryNo, s.itemCode)
      key = paper === null ? undefined : byPaper.get(paper)
    }
    if (key === undefined || !shorts.has(key)) continue
    const applied = { ...s, void: s.kind === 'came' && !postedIds.has(s.ref), overdrawn: false }
    own.set(key, [...(own.get(key) ?? []), applied])
  }
  const taken = new Map<string, number>()
  for (const s of [...own.values()].flat()) {
    if (s.kind !== 'came' || s.void) continue
    const from = keyOf(s.ref, s.itemCode)
    taken.set(from, (taken.get(from) ?? 0) + s.qty)
  }
  const overdrawn = new Set(
    posted.flatMap((r) =>
      [...new Set(r.lines.map((l) => l.itemCode))].flatMap((code) =>
        code !== null && (taken.get(keyOf(r.id, code)) ?? 0) > piecesOn(r, code)
          ? [keyOf(r.id, code)]
          : [],
      ),
    ),
  )
  return [...shorts].map(([key, { receipt, itemCode, short, shortMinor }]): Shortage => {
    const rows = (own.get(key) ?? [])
      .map((s) =>
        s.kind === 'came' && overdrawn.has(keyOf(s.ref, s.itemCode))
          ? { ...s, overdrawn: true }
          : s,
      )
      .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id))
    const settled = rows.reduce((n, s) => n + (s.void ? 0 : s.qty), 0)
    const remaining = Math.max(0, short - settled)
    return {
      key,
      receiptId: receipt.id,
      itemCode,
      supplier: receipt.supplier.trim(),
      companyKey: supplierKey(receipt.supplier),
      deliveryNo: receipt.deliveryNo.trim(),
      invoiceNo: receipt.invoiceNo.trim(),
      day: receipt.businessDate,
      short,
      shortMinor,
      settled,
      remaining,
      remainingMinor: Math.round((shortMinor * remaining) / short),
      settlements: rows,
    }
  })
}

/**
 * The settlements by the receipt they are read on: the one they were written against, and the
 * corrected copy that took them when it was cancelled.
 */
export const settlementsOnReceipts = (
  receipts: readonly ReceiptRow[],
  settlements: readonly Settlement[],
): Settlement[] => [
  ...settlements,
  ...followShortages(receipts, settlements).flatMap((s) =>
    s.settlements
      .filter((w) => w.receiptId !== s.receiptId)
      .map((w) => ({ ...w, receiptId: s.receiptId })),
  ),
]

export interface Arrival {
  readonly receiptId: string
  readonly day: string
  readonly deliveryNo: string
  /** Pieces of the item counted on it that no other shortage was closed with. */
  readonly free: number
}

/**
 * Settlements that no shortage holds: their receipt was cancelled and no corrected copy took them,
 * or it has not arrived from the other device yet. They close nothing.
 */
export function orphanedSettlements(
  shortages: readonly Shortage[],
  settlements: readonly Settlement[],
): Settlement[] {
  const held = new Set(shortages.flatMap((s) => s.settlements.map((w) => w.id)))
  return settlements.filter((s) => !held.has(s.id))
}

/**
 * The later receipts of the company that could be the ones that brought a missing item. Another
 * posting of the short paper itself is not one of them.
 */
export function arrivalsFor(
  shortage: Pick<Shortage, 'receiptId' | 'itemCode' | 'companyKey' | 'day'>,
  receipts: readonly ReceiptRow[],
  shortages: readonly Shortage[],
): Arrival[] {
  const used = new Map<string, number>()
  for (const s of shortages.flatMap((x) => x.settlements)) {
    if (s.kind !== 'came' || s.itemCode !== shortage.itemCode) continue
    used.set(s.ref, (used.get(s.ref) ?? 0) + s.qty)
  }
  const twin = repeatedDeliveries(receipts).find((d) =>
    d.receipts.some((r) => r.id === shortage.receiptId),
  )
  const same = new Set([shortage.receiptId, ...(twin?.receipts.map((r) => r.id) ?? [])])
  return receipts
    .filter(
      (r) =>
        r.status === 'posted' &&
        !same.has(r.id) &&
        r.businessDate >= shortage.day &&
        supplierKey(r.supplier) === shortage.companyKey,
    )
    .flatMap((r): Arrival[] => {
      const free = piecesOn(r, shortage.itemCode) - (used.get(r.id) ?? 0)
      if (free <= 0) return []
      return [{ receiptId: r.id, day: r.businessDate, deliveryNo: r.deliveryNo.trim(), free }]
    })
    .sort((a, b) => a.day.localeCompare(b.day) || a.receiptId.localeCompare(b.receiptId))
}

/** What blocks writing a settlement down, in Arabic. Empty means it can go. */
export function settlementProblems(
  s: Settlement,
  ctx: { readonly today: string; readonly most: number },
): string[] {
  const out: string[] = []
  if (!Number.isInteger(s.qty) || s.qty < 1) out.push('اكتب كام قطعة.')
  else if (s.qty > ctx.most) out.push(`آخرها ${ctx.most} قطعة.`)
  if (s.ref.trim() === '') {
    if (s.kind === 'came') out.push('اختار الإذن اللي جت فيه.')
    else out.push(s.kind === 'credit' ? 'اكتب رقم إشعار الخصم.' : 'اكتب السبب.')
  }
  if (!isRealDay(s.day)) out.push('التاريخ مش صحيح.')
  else if (s.day > ctx.today) out.push('التاريخ ما ينفعش يكون في المستقبل.')
  return out
}
