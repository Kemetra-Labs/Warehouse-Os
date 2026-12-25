import { cairoToday, expiryEndDay, isRealDay } from './dates'
import { hasValidCheckDigit } from './items'
import { formatMoney, lineTotalMinor } from './money'
import { nameKey, normalizeDigits } from './search'
import {
  MOVEMENT_TYPES,
  type Item,
  type NewMovement,
  type Receipt,
  type ReceiptLine,
} from './types'
import { isUnusualPieces, isUnusualPrice } from './unusual'
import { docNo } from './itemLabel'

/** The editable part of a receipt: header and lines. Status and timestamps live on the document. */
export interface ReceiptDraft {
  readonly supplier: string
  readonly deliveryNo: string
  readonly invoiceNo: string
  readonly invoiceDate: string | null
  readonly supplyRequestNo: string | null
  readonly supplyOrderNo: string | null
  readonly businessDate: string
  readonly lines: readonly ReceiptLine[]
}

export type IssueCode =
  | 'no-lines'
  | 'nothing-received'
  | 'unresolved'
  | 'invoiced-qty'
  | 'counted-qty'
  | 'diff-reason'
  | 'bad-expiry'
  | 'bad-date'
  | 'future-date'
  | 'duplicate-delivery'

export interface ReceiptIssue {
  readonly code: IssueCode
  /** Arabic text for the user. */
  readonly message: string
  /** 1-based line number (`ReceiptLine.n`) for line issues. */
  readonly line?: number
  /** For `duplicate-delivery`: the receipt that already holds this delivery number (FR-030b). */
  readonly existingId?: string
}

export interface ExistingReceipt {
  readonly id: string
  readonly deliveryNo: string
  readonly supplier: string
  readonly status: Receipt['status']
}

export interface ValidationContext {
  /** Today in Cairo, `YYYY-MM-DD` (see `cairoToday`). */
  readonly today: string
  /** Every receipt the app knows, for the duplicate delivery-note check. */
  readonly existing: readonly ExistingReceipt[]
  /** The id of the receipt being posted, so it never counts as its own duplicate. */
  readonly selfId: string
}

/** The item facts a post needs. `Item` satisfies it. */
export type PostItem = Pick<Item, 'code' | 'priceMinor'> & { readonly gtins: readonly string[] }

export interface PostContext {
  readonly id: string
  readonly items: readonly PostItem[]
  readonly uid: string
  readonly deviceId: string
}

export interface PlannedMovement {
  readonly id: string
  /** `postedAt` is stamped by the server in the adapter. */
  readonly data: NewMovement
}

/** Barcodes a receipt teaches an item: appended to the item with `arrayUnion`. */
export interface GtinLink {
  readonly code: string
  readonly addGtins: readonly string[]
}

export type PostWarning =
  | {
      readonly kind: 'gtin-held'
      readonly line: number
      readonly gtin: string
      readonly heldBy: readonly string[]
      readonly message: string
    }
  | {
      /** `gtin-checksum`: its last digit is wrong, so it was mistyped and no box would match it. */
      readonly kind: 'gtin-unsupported' | 'gtin-checksum'
      readonly line: number
      readonly gtin: string
      readonly message: string
    }
  | {
      /** Goods came in at price 0: the ledger would keep 0 for good. */
      readonly kind: 'zero-price'
      readonly line: number
      readonly message: string
    }
  | {
      /** A number that looks mistyped (see `unusual.ts`). */
      readonly kind: 'unusual-qty' | 'unusual-price'
      readonly line: number
      readonly message: string
    }
  | {
      /** About the receipt itself. Not blocking: goods can come before their papers. */
      readonly kind: 'no-supplier' | 'no-delivery-no' | 'number-elsewhere'
      readonly line: null
      readonly message: string
    }

/**
 * A posted receipt changes no item price: the price in use is derived from the ledger (the latest
 * non-cancelled purchase), so cancelling a receipt gives the old price back by itself.
 */
export interface PostBatch {
  readonly movements: readonly PlannedMovement[]
  readonly gtinLinks: readonly GtinLink[]
  readonly warnings: readonly PostWarning[]
}

const STORED_GTIN = /^(\d{8}|\d{13})$/

export function newLine(n: number): ReceiptLine {
  return {
    n,
    itemCode: null,
    scannedGtin: null,
    authorityCode: null,
    batchNo: null,
    mfgDate: null,
    expiry: null,
    invoicedQty: 0,
    countedQty: 0,
    priceMinor: 0,
    prevPriceMinor: 0,
    diffReason: null,
    expiredReason: null,
  }
}

export function newDraft(businessDate: string = cairoToday()): ReceiptDraft {
  return {
    supplier: '',
    deliveryNo: '',
    invoiceNo: '',
    invoiceDate: null,
    supplyRequestNo: null,
    supplyOrderNo: null,
    businessDate,
    lines: [],
  }
}

/** The document written while the receipt is a draft (rules: create only as a draft). */
export function toDraftDoc(draft: ReceiptDraft): Omit<Receipt, 'postedAt' | 'cancelledAt'> & {
  readonly postedAt: null
  readonly cancelledAt: null
} {
  return {
    status: 'draft',
    supplier: draft.supplier,
    deliveryNo: draft.deliveryNo,
    invoiceNo: draft.invoiceNo,
    invoiceDate: draft.invoiceDate,
    supplyRequestNo: draft.supplyRequestNo,
    supplyOrderNo: draft.supplyOrderNo,
    businessDate: draft.businessDate,
    lines: draft.lines.map((l) => ({ ...l })),
    postedAt: null,
    cancelledAt: null,
    cancelReason: null,
  }
}

/** FR-031: the price differs from the item's previous one, so the line is flagged. */
export function priceChanged(line: ReceiptLine): boolean {
  return line.itemCode !== null && line.priceMinor !== line.prevPriceMinor
}

/** A line's value: counted quantity (default) or invoiced quantity, times the unit price. */
export function lineValueMinor(
  line: ReceiptLine,
  basis: 'counted' | 'invoiced' = 'counted',
): number {
  return lineTotalMinor(basis === 'counted' ? line.countedQty : line.invoicedQty, line.priceMinor)
}

export function receiptTotalMinor(
  lines: readonly ReceiptLine[],
  basis: 'counted' | 'invoiced' = 'counted',
): number {
  return lines.reduce((sum, l) => sum + lineValueMinor(l, basis), 0)
}

/** One form for a typed and a scanned number: Western digits, no spaces or direction marks. */
export function normalizeNo(value: string): string {
  return normalizeDigits(value)
    .replace(/[\s\u200e\u200f]/g, '')
    .toLowerCase()
}

export type DeliveryNote = Pick<ReceiptDraft, 'deliveryNo' | 'supplier'>

/** The receipts with this delivery number, whatever the company. */
function withNumber(
  existing: readonly ExistingReceipt[],
  deliveryNo: string,
  excludeId?: string,
): readonly ExistingReceipt[] {
  const key = normalizeNo(deliveryNo)
  if (key === '') return []
  // A cancelled receipt does not block re-entering the same delivery note (e.g. after a mistake).
  return existing.filter(
    (r) => r.id !== excludeId && r.status !== 'cancelled' && normalizeNo(r.deliveryNo) === key,
  )
}

/** FR-030b: the receipt that already holds this delivery number of this company. */
export function findDuplicateDelivery(
  existing: readonly ExistingReceipt[],
  { deliveryNo, supplier }: DeliveryNote,
  excludeId?: string,
): ExistingReceipt | null {
  const company = nameKey(supplier)
  return (
    withNumber(existing, deliveryNo, excludeId).find((r) => nameKey(r.supplier) === company) ?? null
  )
}

/**
 * Two companies can use one number, so another name does not make a duplicate; but a name can be
 * missing, or be the same company spelled another way. What to say then, or null. With no company
 * on this receipt nothing tells the two apart: it cannot be posted before one is written.
 */
export function numberElsewhere(
  existing: readonly ExistingReceipt[],
  { deliveryNo, supplier }: DeliveryNote,
  excludeId?: string,
): string | null {
  const company = nameKey(supplier)
  const others = withNumber(existing, deliveryNo, excludeId).filter(
    (r) => nameKey(r.supplier) !== company,
  )
  if (others.length === 0) return null
  const names = [
    ...new Set(
      others.map((r) => (r.supplier.trim() === '' ? 'إذن من غير اسم شركة' : r.supplier.trim())),
    ),
  ]
  const taken = `رقم الإذن ${docNo(deliveryNo)} متسجّل قبل كده (${names.join('، ')}).`
  return company === ''
    ? `${taken} لو ده من شركة تانية، اكتب اسمها في بيانات الإذن`
    : `${taken} لو هو نفس الإذن، يبقى متسجّل خلاص وبلاش تعتمده تاني`
}

function hasText(value: string | null): boolean {
  return value !== null && value.trim() !== ''
}

/** A company of spaces, dots or invisible marks is no company. */
const isNamed = (draft: ReceiptDraft): boolean => nameKey(draft.supplier) !== ''

function lineIssues(line: ReceiptLine): ReceiptIssue[] {
  const out: ReceiptIssue[] = []
  const add = (code: IssueCode, message: string): void => {
    out.push({ code, message, line: line.n })
  }
  const at = `السطر ${line.n}`
  if (line.itemCode === null) add('unresolved', `${at}: اختار الصنف الأول`)
  if (line.invoicedQty <= 0) add('invoiced-qty', `${at}: الكمية في الفاتورة لازم تكون أكبر من صفر`)
  if (line.countedQty < 0) add('counted-qty', `${at}: الكمية المعدودة مينفعش تكون بالسالب`)
  if (line.countedQty >= 0 && line.invoicedQty > 0 && line.countedQty !== line.invoicedQty) {
    if (!hasText(line.diffReason)) add('diff-reason', `${at}: اكتب سبب الفرق بين الفاتورة والعدّ`)
  }
  if (line.expiry !== null && line.expiry !== '') {
    const end = expiryEndDay(line.expiry)
    if (end === null) add('bad-expiry', `${at}: تاريخ الصلاحية مش مفهوم`)
  }
  return out
}

function headerIssues(draft: ReceiptDraft, ctx: ValidationContext): ReceiptIssue[] {
  const out: ReceiptIssue[] = []
  if (!isRealDay(draft.businessDate)) {
    out.push({ code: 'bad-date', message: 'تاريخ الاستلام مش صحيح' })
  } else if (draft.businessDate > ctx.today) {
    out.push({ code: 'future-date', message: 'تاريخ الاستلام مينفعش يكون في المستقبل' })
  }
  const dup = findDuplicateDelivery(ctx.existing, draft, ctx.selfId)
  const elsewhere = isNamed(draft) ? null : numberElsewhere(ctx.existing, draft, ctx.selfId)
  if (dup) {
    out.push({
      code: 'duplicate-delivery',
      message: `رقم الإذن ${docNo(draft.deliveryNo)} متسجّل قبل كده`,
      existingId: dup.id,
    })
  } else if (elsewhere !== null) {
    out.push({ code: 'duplicate-delivery', message: elsewhere })
  }
  return out
}

/** One delivery posted more than once, the oldest first. */
export interface RepeatedDelivery<T> {
  readonly deliveryNo: string
  readonly receipts: readonly T[]
}

/** What came in, per item: one device may split by batch what the other wrote on one line. */
function contentsOf(r: Pick<Receipt, 'lines'>): string {
  const pieces = new Map<string, number>()
  for (const { itemCode, countedQty } of r.lines) {
    if (itemCode === null || countedQty === 0) continue
    pieces.set(itemCode, (pieces.get(itemCode) ?? 0) + countedQty)
  }
  return JSON.stringify([...pieces].sort(([a], [b]) => a.localeCompare(b)))
}

/**
 * Two devices with no network can each post the same paper, and the stock then holds it twice.
 * Posted receipts with one number are one delivery when the company is the same. Under another
 * spelling of it, or none, the invoice number and the pieces must be the same too: two companies
 * may share a number, and a pair accepted when posting must not be told for ever.
 */
export function repeatedDeliveries<
  T extends ExistingReceipt & Pick<Receipt, 'lines' | 'businessDate' | 'invoiceNo'>,
>(receipts: readonly T[]): RepeatedDelivery<T>[] {
  const byNumber = new Map<string, T[]>()
  for (const r of receipts) {
    const key = normalizeNo(r.deliveryNo)
    if (r.status !== 'posted' || key === '') continue
    byNumber.set(key, [...(byNumber.get(key) ?? []), r])
  }
  const same = (a: T, b: T): boolean =>
    nameKey(a.supplier) === nameKey(b.supplier) ||
    (normalizeNo(a.invoiceNo) !== '' &&
      normalizeNo(a.invoiceNo) === normalizeNo(b.invoiceNo) &&
      contentsOf(a) === contentsOf(b))
  return [...byNumber.values()].flatMap((all) => {
    const groups: T[][] = []
    for (const r of all) {
      const mine = groups.filter((g) => g.some((other) => same(other, r)))
      for (const g of mine) groups.splice(groups.indexOf(g), 1)
      groups.push([...mine.flat(), r])
    }
    return groups
      .filter((g) => g.length > 1)
      .map((g) => ({
        deliveryNo: g[0]?.deliveryNo.trim() ?? '',
        receipts: g.sort((a, b) => a.businessDate.localeCompare(b.businessDate)),
      }))
  })
}

/** Everything that blocks posting, in Arabic. An empty list means the receipt can be posted. */
export function validateForPost(draft: ReceiptDraft, ctx: ValidationContext): ReceiptIssue[] {
  if (draft.lines.length === 0) {
    return [{ code: 'no-lines', message: 'الاستلام فاضي. ضيف سطر واحد على الأقل' }]
  }
  const lines = draft.lines.flatMap((l) => lineIssues(l))
  // Nothing counted moves no stock, so there would be nothing to cancel later and the delivery
  // number would stay taken for good. Said once the lines themselves are right.
  const nothing: ReceiptIssue[] =
    lines.length === 0 && draft.lines.every((l) => l.countedQty === 0)
      ? [
          {
            code: 'nothing-received',
            message: 'مفيش ولا قطعة اتعدّت. الإذن محتاج صنف واحد وصل على الأقل',
          },
        ]
      : []
  return [...headerIssues(draft, ctx), ...nothing, ...lines]
}

function noteOf(line: ReceiptLine): string | null {
  const parts = [line.diffReason, line.expiredReason].filter(hasText).map((p) => (p ?? '').trim())
  return parts.length > 0 ? parts.join(' - ') : null
}

function movementFor(
  draft: ReceiptDraft,
  line: ReceiptLine,
  itemCode: string,
  ctx: PostContext,
): PlannedMovement {
  return {
    id: `${ctx.id}-L${line.n}`,
    data: {
      type: MOVEMENT_TYPES.ADD,
      itemCode,
      qty: line.countedQty,
      businessDate: draft.businessDate,
      priceMinor: line.priceMinor,
      batchNo: line.batchNo,
      expiry: line.expiry === '' ? null : line.expiry,
      docNumber: draft.deliveryNo.trim() === '' ? null : draft.deliveryNo.trim(),
      reference: draft.invoiceNo.trim() === '' ? null : draft.invoiceNo.trim(),
      note: noteOf(line),
      supplier: draft.supplier.trim() === '' ? null : draft.supplier.trim(),
      source: { kind: 'receipt', id: ctx.id },
      substituteFor: null,
      reverses: null,
      reason: null,
      deviceId: ctx.deviceId,
      createdBy: ctx.uid,
    },
  }
}

interface ResolvedLine {
  readonly line: ReceiptLine
  readonly item: PostItem
}

function resolveLines(draft: ReceiptDraft, ctx: PostContext): ResolvedLine[] {
  const byCode = new Map(ctx.items.map((i) => [i.code, i]))
  return draft.lines.map((line) => {
    const item = line.itemCode === null ? undefined : byCode.get(line.itemCode)
    if (!item)
      throw new Error(`Receipt line ${line.n} has no known item (${line.itemCode ?? 'null'})`)
    return { line, item }
  })
}

function planGtins(
  resolved: readonly ResolvedLine[],
  items: readonly PostItem[],
): { links: Map<string, string[]>; warnings: PostWarning[] } {
  const links = new Map<string, string[]>()
  const warnings: PostWarning[] = []
  for (const { line, item } of resolved) {
    const gtin = line.scannedGtin
    if (gtin === null || gtin === '' || item.gtins.includes(gtin)) continue
    if (!STORED_GTIN.test(gtin)) {
      warnings.push({
        kind: 'gtin-unsupported',
        line: line.n,
        gtin,
        message: `السطر ${line.n}: الباركود ${gtin} مش هيتربط بالصنف (الطول مش مدعوم)`,
      })
      continue
    }
    if (!hasValidCheckDigit(gtin)) {
      warnings.push({
        kind: 'gtin-checksum',
        line: line.n,
        gtin,
        message: `السطر ${line.n}: الباركود ${gtin} رقمه الأخير مش مظبوط، غالبًا فيه رقم غلط. مش هيتربط بالصنف`,
      })
      continue
    }
    const heldBy = items.filter((i) => i.code !== item.code && i.gtins.includes(gtin))
    if (heldBy.length > 0) {
      const codes = heldBy.map((i) => i.code)
      warnings.push({
        kind: 'gtin-held',
        line: line.n,
        gtin,
        heldBy: codes,
        message: `السطر ${line.n}: الباركود ${gtin} مربوط بصنف تاني (${codes.join('، ')})`,
      })
    }
    const mine = links.get(item.code) ?? []
    if (!mine.includes(gtin)) links.set(item.code, [...mine, gtin])
  }
  return { links, warnings }
}

function priceWarnings(resolved: readonly ResolvedLine[]): PostWarning[] {
  return resolved
    .filter(({ line }) => line.countedQty > 0 && line.priceMinor <= 0)
    .map(({ line }) => ({
      kind: 'zero-price',
      line: line.n,
      message: `السطر ${line.n}: السعر صفر، وهيتسجّل كده في الحركة. ارجع للعدّ واكتب السعر لو معاك`,
    }))
}

/**
 * Lines whose pieces or price look mistyped. Pieces are summed per item, so splitting by batch does
 * not hide them; the invoice's number counts too, since a short count can be given a reason.
 */
function unusualWarnings(
  resolved: readonly ResolvedLine[],
  usual: ReadonlyMap<string, number>,
): PostWarning[] {
  const perItem = new Map<string, ReceiptLine[]>()
  for (const { line, item } of resolved) {
    perItem.set(item.code, [...(perItem.get(item.code) ?? []), line])
  }
  const out: PostWarning[] = [...perItem].flatMap(([code, lines]): PostWarning[] => {
    const counted = lines.reduce((n, l) => n + l.countedQty, 0)
    const invoiced = lines.reduce((n, l) => n + l.invoicedQty, 0)
    const qty = Math.max(counted, invoiced)
    const most = usual.get(code)
    const [first] = lines
    if (!first || !isUnusualPieces(qty, most)) return []
    const where =
      lines.length === 1
        ? `السطر ${first.n}: ${qty} قطعة`
        : `السطور ${lines.map((l) => l.n).join('، ')}: ${qty} قطعة من صنف واحد`
    const paper = invoiced > counted ? ' في الفاتورة' : ''
    return [
      {
        kind: 'unusual-qty',
        line: first.n,
        message: `${where}${paper}، وأكبر استلام قبل كده للصنف ده ${most}. اتأكد من الرقم`,
      },
    ]
  })
  for (const { line } of resolved) {
    if (!isUnusualPrice(line.priceMinor, line.prevPriceMinor)) continue
    out.push({
      kind: 'unusual-price',
      line: line.n,
      message: `السطر ${line.n}: السعر ${formatMoney(line.priceMinor)} ج بعيد عن اللي قبله (${formatMoney(line.prevPriceMinor)} ج). اتأكد من الرقم`,
    })
  }
  return out
}

/** A posted receipt is never edited, so what its header lacks is said before. */
function headerWarnings(
  draft: ReceiptDraft,
  existing: readonly ExistingReceipt[],
  selfId: string,
): PostWarning[] {
  const out: PostWarning[] = []
  if (!isNamed(draft)) {
    out.push({
      kind: 'no-supplier',
      line: null,
      message: 'اسم الشركة مش مكتوب. ارجع للعدّ واكتبه في بيانات الإذن لو معاك',
    })
  }
  if (!hasText(draft.deliveryNo)) {
    out.push({
      kind: 'no-delivery-no',
      line: null,
      message:
        'رقم الإذن مش مكتوب، فلو الإذن ده اتسجّل مرتين محدش هينبّهك. ارجع للعدّ واكتبه لو معاك',
    })
  }
  const elsewhere = isNamed(draft) ? numberElsewhere(existing, draft, selfId) : null
  if (elsewhere !== null) out.push({ kind: 'number-elsewhere', line: null, message: elsewhere })
  return out
}

/** What the storekeeper must acknowledge about the lines before posting. */
function planWarnings(
  resolved: readonly ResolvedLine[],
  gtinWarnings: readonly PostWarning[],
): PostWarning[] {
  return [...priceWarnings(resolved), ...gtinWarnings]
}

/**
 * Pure plan of a post. Throws when a line has no known item: `validateForPost` must pass first.
 * Lines with counted 0 write no movement.
 */
export function toPostBatch(draft: ReceiptDraft, ctx: PostContext): PostBatch {
  const resolved = resolveLines(draft, ctx)
  const received = resolved.filter((r) => r.line.countedQty > 0)
  const { links, warnings } = planGtins(resolved, ctx.items)
  return {
    movements: received.map((r) => movementFor(draft, r.line, r.item.code, ctx)),
    gtinLinks: [...links].map(([code, addGtins]) => ({ code, addGtins })),
    warnings: planWarnings(resolved, warnings),
  }
}

export interface PostPreview {
  readonly issues: readonly ReceiptIssue[]
  readonly warnings: readonly PostWarning[]
}

/**
 * What the confirm step shows before anything is queued (FR-033: warn first): the blocking
 * issues plus the warnings (header, price, GTIN), for the lines that already resolve to an item.
 */
export function previewPost(
  draft: ReceiptDraft,
  ctx: ValidationContext & {
    readonly items: readonly PostItem[]
    /** The most of each item one receipt brought before (`usualPieces`). */
    readonly usual?: ReadonlyMap<string, number>
  },
): PostPreview {
  const byCode = new Map(ctx.items.map((i) => [i.code, i]))
  const resolved = draft.lines.flatMap((line): ResolvedLine[] => {
    const item = line.itemCode === null ? undefined : byCode.get(line.itemCode)
    return item ? [{ line, item }] : []
  })
  return {
    issues: validateForPost(draft, ctx),
    warnings: [
      ...headerWarnings(draft, ctx.existing, ctx.selfId),
      ...unusualWarnings(resolved, ctx.usual ?? new Map()),
      ...planWarnings(resolved, planGtins(resolved, ctx.items).warnings),
    ],
  }
}
