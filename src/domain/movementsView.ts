/**
 * The ledger screen (الحركات), purely: every movement as a row, newest first, with its item,
 * document, signed quantity and the link between a reversal and its original; the filters the
 * screen keeps in its address; the quick date ranges; and the totals of what is shown.
 *
 * Nothing is hidden here. A cancelled document's movements stay in the list, marked; a reversal
 * stays beside its original. Only the user's own filters narrow the list.
 */
import { effect } from './ledger'
import { searchHay, searchWords } from './search'
import { isLoan, loanWord } from './loan'
import { isSupplierReturn } from './supplierReturn'
import { MOVEMENT_TYPE_LIST, type Movement, type MovementSource } from './types'
import { docNo, ltrNumbers } from './itemLabel'

export type MovementType = (typeof MOVEMENT_TYPE_LIST)[number]
export type SourceKind = MovementSource['kind']

export const SOURCE_KINDS: readonly SourceKind[] = ['receipt', 'issue', 'manual', 'count', 'import']

/** The words the storekeeper uses for where a movement came from. */
export const SOURCE_LABELS: Readonly<Record<SourceKind, string>> = {
  receipt: 'استلام',
  issue: 'صرف',
  manual: 'يدوي',
  count: 'جرد',
  import: 'استيراد',
}

export type ViewMovement = Movement & { readonly id: string }

export interface ViewItem {
  readonly code: string
  readonly nameAr: string
  readonly nameEn?: string | undefined
  readonly size?: string | undefined
}

export interface ViewReceipt {
  readonly id: string
  readonly deliveryNo: string
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly cancelReason: string | null
}

export interface ViewIssueBatch {
  readonly id: string
  readonly number: number
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly cancelReason: string | null
}

export interface ViewCount {
  readonly id: string
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly cancelReason: string | null
}

export interface ViewContext {
  readonly items: readonly ViewItem[]
  readonly receipts: readonly ViewReceipt[]
  readonly issueBatches: readonly ViewIssueBatch[]
  readonly counts?: readonly ViewCount[]
  /** Milliseconds of a posting time (`toMillis` from dates.ts). */
  readonly millisOf: (postedAt: unknown) => number
}

/** What a reversal undoes, in words the row can show. */
export interface ReversedOriginal {
  readonly id: string
  /** Null when the original is not among the loaded movements. */
  readonly type: MovementType | null
  readonly effect: number | null
  readonly businessDate: string | null
  readonly docLabel: string | null
}

export interface MovementView {
  readonly id: string
  readonly movement: ViewMovement
  readonly type: MovementType
  readonly itemCode: string
  /** The item's Arabic name; the code when the item is not in the catalogue. */
  readonly itemName: string
  readonly itemSize: string
  /** Signed effect on the balance: + in, − out. */
  readonly effect: number
  readonly businessDate: string
  readonly priceMinor: number
  /** effect × price: what the movement moved in value, signed. */
  readonly valueMinor: number
  readonly source: SourceKind
  /** The document reference: "إذن 1234", "دفعة 7", the manual reason, the workbook. */
  readonly docLabel: string
  /** Where tapping the row goes. */
  readonly link: string
  /** The movement belongs to a cancelled receipt or issue batch: dimmed, still listed. */
  readonly docCancelled: boolean
  /** This movement was reversed ("اتلغت"): by which movement, and why. */
  readonly reversedBy: { readonly id: string; readonly reason: string | null } | null
  /** This movement is a reversal: of what. */
  readonly reverses: ReversedOriginal | null
  /** For sorting: posting time in ms (a not-yet-stamped post counts as the newest). */
  readonly postedMs: number
  /** Item code, names and size, folded for search. */
  readonly searchText: string
}

function nonEmpty(s: string | null | undefined): s is string {
  return s !== null && s !== undefined && s.trim() !== ''
}

const itemLink = (code: string): string => `/items/${encodeURIComponent(code)}`

function documentOf(
  m: ViewMovement,
  receipts: ReadonlyMap<string, ViewReceipt>,
  batches: ReadonlyMap<string, ViewIssueBatch>,
  counts: ReadonlyMap<string, ViewCount>,
): {
  readonly label: string
  readonly link: string
  readonly cancelled: boolean
  readonly reason: string | null
} {
  const { source } = m
  if (source.kind === 'receipt') {
    const r = source.id === null ? undefined : receipts.get(source.id)
    const no = nonEmpty(r?.deliveryNo) ? r.deliveryNo : m.docNumber
    return {
      label: nonEmpty(no) ? `إذن ${docNo(no)}` : 'إذن استلام',
      link: source.id === null ? itemLink(m.itemCode) : `/receive/${encodeURIComponent(source.id)}`,
      cancelled: r?.status === 'cancelled',
      reason: r?.cancelReason ?? null,
    }
  }
  if (source.kind === 'issue') {
    const b = source.id === null ? undefined : batches.get(source.id)
    return {
      label: b ? `دفعة ${b.number}` : nonEmpty(m.reference) ? m.reference : 'دفعة صرف',
      link: source.id === null ? itemLink(m.itemCode) : `/issue/${encodeURIComponent(source.id)}`,
      cancelled: b?.status === 'cancelled',
      reason: b?.cancelReason ?? null,
    }
  }
  if (source.kind === 'count') {
    const c = source.id === null ? undefined : counts.get(source.id)
    return {
      label: ['جرد', m.reason].filter(nonEmpty).join(' · '),
      link: source.id === null ? itemLink(m.itemCode) : `/count/${encodeURIComponent(source.id)}`,
      cancelled: c?.status === 'cancelled',
      reason: c?.cancelReason ?? null,
    }
  }
  if (source.kind === 'import') {
    const parts = ['من ملف الإكسيل', ltrNumbers(m.docNumber ?? ''), m.reference].filter(nonEmpty)
    return { label: parts.join(' · '), link: itemLink(m.itemCode), cancelled: false, reason: null }
  }
  if (isLoan(m)) {
    const word = loanWord(m)
    const parts = [
      m.reverses === null ? word : `إلغاء ${word}`,
      m.supplier,
      m.docNumber === null ? null : `إذن ${docNo(m.docNumber)}`,
      m.reason === word ? null : m.reason,
    ]
    return {
      label: parts.filter(nonEmpty).join(' · '),
      link: `/loans/${source.id}`,
      cancelled: false,
      reason: null,
    }
  }
  if (isSupplierReturn(m)) {
    const what = m.reverses === null ? 'مرتجع للشركة' : 'إلغاء مرتجع للشركة'
    const parts = [what, m.docNumber === null ? null : `إذن ${docNo(m.docNumber)}`, m.reason]
    return {
      label: parts.filter(nonEmpty).join(' · '),
      link: `/company-return/${source.id}`,
      cancelled: false,
      reason: null,
    }
  }
  return {
    label: [m.reason ?? 'حركة يدوية', source.id === null ? null : m.reference]
      .filter(nonEmpty)
      .join(' · '),
    link: source.id === null ? itemLink(m.itemCode) : `/issue/${encodeURIComponent(source.id)}`,
    cancelled: false,
    reason: null,
  }
}

/** Newest first: business date, then posting time, then id (all descending). */
export function compareNewestFirst(
  a: Pick<MovementView, 'businessDate' | 'postedMs' | 'id'>,
  b: Pick<MovementView, 'businessDate' | 'postedMs' | 'id'>,
): number {
  if (a.businessDate !== b.businessDate) return a.businessDate < b.businessDate ? 1 : -1
  if (a.postedMs !== b.postedMs) return b.postedMs - a.postedMs
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

/**
 * Every movement as a row, newest first, with its item, document, and the link between a
 * reversal and the movement it reverses.
 */
export function buildMovementViews(
  movements: readonly ViewMovement[],
  ctx: ViewContext,
): MovementView[] {
  const items = new Map(ctx.items.map((i) => [i.code, i]))
  const receipts = new Map(ctx.receipts.map((r) => [r.id, r]))
  const batches = new Map(ctx.issueBatches.map((b) => [b.id, b]))
  const counts = new Map((ctx.counts ?? []).map((c) => [c.id, c]))
  const byId = new Map(movements.map((m) => [m.id, m]))
  const reversalOf = new Map<string, ViewMovement>()
  for (const m of movements) if (m.reverses !== null) reversalOf.set(m.reverses, m)

  const docs = new Map(movements.map((m) => [m.id, documentOf(m, receipts, batches, counts)]))

  const views = movements.map((m): MovementView => {
    const item = items.get(m.itemCode)
    const doc = docs.get(m.id) ?? documentOf(m, receipts, batches, counts)
    const signed = effect(m)
    const ms = ctx.millisOf(m.postedAt)
    const reversal = reversalOf.get(m.id)
    const original = m.reverses === null ? undefined : byId.get(m.reverses)
    return {
      id: m.id,
      movement: m,
      type: m.type,
      itemCode: m.itemCode,
      itemName: item?.nameAr ?? m.itemCode,
      itemSize: item?.size ?? '',
      effect: signed,
      businessDate: m.businessDate,
      priceMinor: m.priceMinor,
      valueMinor: signed * m.priceMinor,
      source: m.source.kind,
      docLabel: doc.label,
      link: doc.link,
      docCancelled: doc.cancelled,
      reversedBy: reversal
        ? { id: reversal.id, reason: nonEmpty(reversal.reason) ? reversal.reason : doc.reason }
        : null,
      reverses:
        m.reverses === null
          ? null
          : {
              id: m.reverses,
              type: original?.type ?? null,
              effect: original ? effect(original) : null,
              businessDate: original?.businessDate ?? null,
              docLabel: original ? (docs.get(original.id)?.label ?? null) : null,
            },
      postedMs: ms > 0 ? ms : Number.MAX_SAFE_INTEGER,
      searchText: searchHay(
        `${m.itemCode} ${item?.nameAr ?? ''} ${item?.nameEn ?? ''} ${item?.size ?? ''}`,
      ),
    }
  })
  return views.sort(compareNewestFirst)
}

// ---------------------------------------------------------------- filters

export interface MovementsQuery {
  /** Empty means every type. */
  readonly types: readonly MovementType[]
  /** Inclusive `YYYY-MM-DD` bounds on the business date; null is open. */
  readonly from: string | null
  readonly to: string | null
  /** Item name or code, as typed. */
  readonly item: string
  /** Empty means every source. */
  readonly sources: readonly SourceKind[]
}

export const EMPTY_QUERY: MovementsQuery = {
  types: [],
  from: null,
  to: null,
  item: '',
  sources: [],
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

export function isEmptyQuery(q: MovementsQuery): boolean {
  return (
    q.types.length === 0 &&
    q.sources.length === 0 &&
    q.from === null &&
    q.to === null &&
    q.item.trim() === ''
  )
}

/** How many filters are on (for the "more filters" summary). */
export function activeFilterCount(q: MovementsQuery): number {
  return (
    (q.types.length > 0 ? 1 : 0) +
    (q.sources.length > 0 ? 1 : 0) +
    (q.from !== null || q.to !== null ? 1 : 0) +
    (q.item.trim() !== '' ? 1 : 0)
  )
}

/** Does a movement's item match the typed text: part of the code, or every word of the name. */
export function matchesItem(view: Pick<MovementView, 'searchText'>, text: string): boolean {
  const words = searchWords(text)
  return words.every((w) => view.searchText.includes(w))
}

export function filterMovementViews(
  views: readonly MovementView[],
  q: MovementsQuery,
): MovementView[] {
  const types = new Set(q.types)
  const sources = new Set(q.sources)
  let { from, to } = q
  if (from !== null && to !== null && from > to) [from, to] = [to, from]
  const text = q.item.trim()
  return views.filter(
    (v) =>
      (types.size === 0 || types.has(v.type)) &&
      (sources.size === 0 || sources.has(v.source)) &&
      (from === null || v.businessDate >= from) &&
      (to === null || v.businessDate <= to) &&
      (text === '' || matchesItem(v, text)),
  )
}

export interface MovementTotals {
  readonly count: number
  /** Sum of the positive effects (pieces in). */
  readonly inQty: number
  /** Sum of the negative effects, as a positive number (pieces out). */
  readonly outQty: number
  /** Sum of effect × price: the net value moved, signed. */
  readonly valueMinor: number
}

export function movementTotals(views: readonly MovementView[]): MovementTotals {
  let inQty = 0
  let outQty = 0
  let valueMinor = 0
  for (const v of views) {
    if (v.effect > 0) inQty += v.effect
    else outQty -= v.effect
    valueMinor += v.valueMinor
  }
  return { count: views.length, inQty, outQty, valueMinor }
}

// ---------------------------------------------------------------- the address

const TYPE_SET = new Set<string>(MOVEMENT_TYPE_LIST)
const SOURCE_BY_WORD = new Map<string, SourceKind>([
  ...SOURCE_KINDS.map((k) => [k, k] as const),
  ...SOURCE_KINDS.map((k) => [SOURCE_LABELS[k], k] as const),
])

/** Every value of a repeated key, also split on commas: `type=صرف&type=إضافة` or `type=صرف,إضافة`. */
function listOf(params: URLSearchParams, key: string): string[] {
  return params
    .getAll(key)
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean)
}

const unique = <T>(xs: readonly T[]): T[] => [...new Set(xs)]

/**
 * The query from the address. Unknown values are dropped, never an error:
 * `type` (إضافة|صرف|مرتجع|تسوية, repeatable), `from` and `to` (YYYY-MM-DD), `item` (name or
 * code), `source` (receipt|issue|manual|count|import or استلام|صرف|يدوي|جرد|استيراد, repeatable).
 */
export function queryFromParams(params: URLSearchParams): MovementsQuery {
  const day = (key: string): string | null => {
    const v = params.get(key)
    return v !== null && DAY.test(v) ? v : null
  }
  return {
    types: unique(listOf(params, 'type').filter((t): t is MovementType => TYPE_SET.has(t))),
    from: day('from'),
    to: day('to'),
    item: params.get('item') ?? '',
    sources: unique(
      listOf(params, 'source').flatMap((s) => {
        const kind = SOURCE_BY_WORD.get(s)
        return kind === undefined ? [] : [kind]
      }),
    ),
  }
}

/** The address for a query, in a stable order (types and sources in their list order). */
export function paramsFromQuery(q: MovementsQuery): URLSearchParams {
  const out = new URLSearchParams()
  for (const t of MOVEMENT_TYPE_LIST) if (q.types.includes(t)) out.append('type', t)
  if (q.from !== null) out.set('from', q.from)
  if (q.to !== null) out.set('to', q.to)
  if (q.item.trim() !== '') out.set('item', q.item.trim())
  for (const s of SOURCE_KINDS) if (q.sources.includes(s)) out.append('source', s)
  return out
}

export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

// ---------------------------------------------------------------- quick ranges

export type DatePreset = 'today' | 'week' | 'month'

export const PRESET_LABELS: Readonly<Record<DatePreset, string>> = {
  today: 'النهارده',
  week: 'الأسبوع ده',
  month: 'الشهر ده',
}

export const DATE_PRESETS: readonly DatePreset[] = ['today', 'week', 'month']

function parseDay(day: string): Date {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

const formatUtcDay = (d: Date): string => d.toISOString().slice(0, 10)

/**
 * The range of a quick preset, ending today (a Cairo day, `cairoToday()`). The week starts on
 * Saturday, as the Egyptian working week does; the month on its first day.
 */
export function presetRange(
  preset: DatePreset,
  today: string,
): { readonly from: string; readonly to: string } {
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'month') return { from: `${today.slice(0, 8)}01`, to: today }
  const d = parseDay(today)
  const sinceSaturday = (d.getUTCDay() + 1) % 7 // Saturday 0, Sunday 1, … Friday 6
  d.setUTCDate(d.getUTCDate() - sinceSaturday)
  return { from: formatUtcDay(d), to: today }
}

/** The preset the query's dates equal, if any. */
export function activePreset(q: MovementsQuery, today: string): DatePreset | null {
  for (const p of DATE_PRESETS) {
    const r = presetRange(p, today)
    if (q.from === r.from && q.to === r.to) return p
  }
  return null
}
