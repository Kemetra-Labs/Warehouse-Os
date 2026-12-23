import { expiryEndDay } from './dates'
import type { ReceiptDraft } from './receipt'
import { newLine } from './receipt'
import type { Item, ReceiptLine } from './types'

/** What a scan can tell about the line it starts. */
export interface LineExtras {
  readonly gtin?: string | null
  readonly authorityCode?: string | null
  readonly batchNo?: string | null
  readonly expiry?: string | null
}

/** A new line from a known item: price prefilled from the last purchase, one piece counted. */
export function lineFromItem(n: number, item: Item, extras: LineExtras = {}): ReceiptLine {
  return {
    ...newLine(n),
    itemCode: item.code,
    scannedGtin: extras.gtin ?? null,
    authorityCode: extras.authorityCode ?? null,
    batchNo: extras.batchNo ?? null,
    expiry: extras.expiry ?? null,
    countedQty: 1,
    priceMinor: item.priceMinor,
    prevPriceMinor: item.priceMinor,
  }
}

/** A new line for a GTIN no item holds yet. The item is chosen later (FR-033). */
export function unresolvedLine(
  n: number,
  gtin: string,
  extras: Pick<LineExtras, 'batchNo' | 'expiry'>,
): ReceiptLine {
  return {
    ...newLine(n),
    scannedGtin: gtin,
    batchNo: extras.batchNo ?? null,
    expiry: extras.expiry ?? null,
    countedQty: 1,
  }
}

/** Appends a line, numbering it after the last one. */
export function addLine(draft: ReceiptDraft, line: ReceiptLine): ReceiptDraft {
  return { ...draft, lines: [...draft.lines, { ...line, n: draft.lines.length + 1 }] }
}

export function patchLine(
  draft: ReceiptDraft,
  n: number,
  patch: Partial<ReceiptLine>,
): ReceiptDraft {
  return { ...draft, lines: draft.lines.map((l) => (l.n === n ? { ...l, ...patch } : l)) }
}

/** Drops a line and renumbers, so numbers stay 1..N (movement ids are only minted on post). */
export function removeLine(draft: ReceiptDraft, n: number): ReceiptDraft {
  const lines = draft.lines.filter((l) => l.n !== n).map((l, i) => ({ ...l, n: i + 1 }))
  return { ...draft, lines }
}

/** Puts a removed line back in its place (at the end, if the lines after it went too). */
export function restoreLine(draft: ReceiptDraft, line: ReceiptLine): ReceiptDraft {
  const at = line.n - 1
  const lines = [...draft.lines.slice(0, at), line, ...draft.lines.slice(at)]
  return { ...draft, lines: lines.map((l, i) => ({ ...l, n: i + 1 })) }
}

/** Points a line at an item. A price that was typed is kept; an empty one takes the item's. */
export function resolveLine(line: ReceiptLine, item: Item): ReceiptLine {
  return {
    ...line,
    itemCode: item.code,
    prevPriceMinor: item.priceMinor,
    priceMinor: line.priceMinor === 0 ? item.priceMinor : line.priceMinor,
  }
}

function hasExpiry(line: ReceiptLine): line is ReceiptLine & { expiry: string } {
  return line.expiry !== null && line.expiry !== ''
}

export function hasBadExpiry(line: ReceiptLine): boolean {
  return hasExpiry(line) && expiryEndDay(line.expiry) === null
}

/** The batch ran out before the receipt's business date. */
export function isExpired(line: ReceiptLine, businessDate: string): boolean {
  if (!hasExpiry(line)) return false
  const end = expiryEndDay(line.expiry)
  return end !== null && end < businessDate
}

/**
 * A line may join the receipt once its expiry (if any) reads. An expired batch is only flagged:
 * expiry is recorded for invoices and the stock count, never a reason to block receiving.
 */
export function canAddLine(line: ReceiptLine): boolean {
  return !hasBadExpiry(line)
}

/**
 * Why a line being filled in cannot join the receipt yet, in Arabic; null when it can. The same
 * conditions `validateForPost` blocks on, except the count difference: its reason is asked for in
 * the review. Batch and expiry are not required (a line may be received without them), so a
 * missing one never blocks. This is the one rule behind every automatic join.
 */
export function joinProblem(line: ReceiptLine): string | null {
  if (line.itemCode === null) return 'اختار الصنف الأول'
  if (line.invoicedQty <= 0) return 'اكتب الكمية في الفاتورة'
  if (hasBadExpiry(line)) return 'تاريخ الصلاحية مش مفهوم'
  return null
}

/** The draft with the open line on it, or null while the line is not ready to join. */
export function joinPending(draft: ReceiptDraft, pending: ReceiptLine): ReceiptDraft | null {
  return joinProblem(pending) === null ? addLine(draft, pending) : null
}

/**
 * A saved receipt whose last line was still being filled in: the receipt without it, and the line,
 * so counting goes on where it stopped. An unfinished line is saved with the draft (nothing typed
 * is ever lost), and `validateForPost` refuses to post it until it is finished.
 */
export function splitOpenLine(draft: ReceiptDraft): {
  readonly draft: ReceiptDraft
  readonly open: ReceiptLine | null
} {
  const last = draft.lines[draft.lines.length - 1]
  if (!last || joinProblem(last) === null) return { draft, open: null }
  return { draft: { ...draft, lines: draft.lines.slice(0, -1) }, open: last }
}

/** Counted minus invoiced: negative is short, positive is over. */
export function lineDiff(line: ReceiptLine): number {
  return line.countedQty - line.invoicedQty
}

/** No lines and no header text: nothing worth saving as a draft yet. */
export function isBlankDraft(draft: ReceiptDraft): boolean {
  const header = [
    draft.supplier,
    draft.deliveryNo,
    draft.invoiceNo,
    draft.invoiceDate,
    draft.supplyRequestNo,
    draft.supplyOrderNo,
  ]
  return draft.lines.length === 0 && header.every((h) => (h ?? '').trim() === '')
}

/** The usual reasons for a count that is under the invoice, and for one over it. */
export const SHORT_REASONS: readonly string[] = ['ناقص من المورد', 'تالف', 'لم يصل']
export const OVER_REASONS: readonly string[] = ['زيادة من المورد', 'الفاتورة مكتوبة غلط']

/** The reasons to offer for a line; none while its count and the invoice agree or are not both in. */
export function reasonsFor(line: ReceiptLine): readonly string[] {
  const diff = lineDiff(line)
  if (line.invoicedQty <= 0 || diff === 0) return []
  return diff > 0 ? OVER_REASONS : SHORT_REASONS
}

/**
 * The draft without the ready reasons its counts no longer call for: "ناقص من المورد" picked at 4
 * of 5, before the fifth was found. A reason typed by hand is only dropped with the difference.
 */
export function withFittingReasons(draft: ReceiptDraft): ReceiptDraft {
  const fits = (line: ReceiptLine): boolean => {
    const reason = line.diffReason?.trim() ?? ''
    if (reason === '' || line.invoicedQty <= 0) return true
    if (lineDiff(line) === 0) return false
    const ready = SHORT_REASONS.includes(reason) || OVER_REASONS.includes(reason)
    return !ready || reasonsFor(line).includes(reason)
  }
  if (draft.lines.every(fits)) return draft
  return { ...draft, lines: draft.lines.map((l) => (fits(l) ? l : { ...l, diffReason: null })) }
}
