import { scopeLabel } from './count'
import { toMillis } from './dates'
import type { Loan } from './loan'
import type { Settlement } from './missing'
import { nameKey, normalizeDigits, plainWord, searchHay, searchWords } from './search'
import type { SupplierReturn } from './supplierReturn'
import { paperNo } from './itemLabel'

interface DocBase {
  readonly id: string
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly businessDate: string
  readonly postedAt: unknown
  readonly cancelReason?: string | null
}

export interface ReceiptLike extends DocBase {
  readonly deliveryNo: string
  readonly supplier: string
  readonly invoiceNo?: string
  readonly supplyRequestNo?: string | null
  readonly supplyOrderNo?: string | null
  readonly lines: readonly {
    readonly diffReason?: string | null
    readonly expiredReason?: string | null
  }[]
}

export interface BatchLike extends DocBase {
  readonly number: number
  readonly rep: string
  readonly permits?: readonly string[]
  readonly requested: readonly unknown[]
  readonly issued?: readonly { readonly negativeReason: string | null }[]
}

export interface CountLike extends DocBase {
  readonly scope: string
  readonly lines: readonly { readonly reason: string | null }[]
}

export type DocumentKind = 'receipt' | 'issue' | 'count' | 'return' | 'loan'

/** What a list of papers can hold: a document, or a line of the ledger that has none of its own. */
export type RecordKind = DocumentKind | 'adjust' | 'import'

/** Something written on a paper that its line in the list does not show. */
export interface DocumentNote {
  readonly label: string
  readonly text: string
}

export interface StoreDocument {
  readonly key: string
  readonly kind: RecordKind
  readonly status: DocBase['status']
  readonly title: string
  /** Its own number: the delivery permit, issue batch or return permit; a count has none. */
  readonly ref: string
  /** The company, the representative, or what was counted. */
  readonly party: string
  /** The one item of a ledger line: shown, but not searched, for items have a search of their own. */
  readonly item?: string
  /** The other numbers written on it: the patient permits, or the invoice. */
  readonly numbers: readonly string[]
  /** The rest that is written on it: shown only when the search found the paper by it. */
  readonly notes: readonly DocumentNote[]
  readonly items: number
  readonly businessDate: string
  readonly cancelled: boolean
  readonly link: string
  readonly postedMs: number
}

/** A post the server has not stamped yet is the newest; so is a draft. */
const stamp = (at: unknown): number => toMillis(at) || Number.MAX_SAFE_INTEGER

/** The notes that say something, each once: the same reason is often on many lines. */
export function notesOf(
  written: readonly (readonly [label: string, text: string | null | undefined])[],
): DocumentNote[] {
  const seen = new Map<string, DocumentNote>()
  for (const [label, raw] of written) {
    const text = raw?.trim() ?? ''
    if (text !== '') seen.set(`${label}|${text}`, { label, text })
  }
  return [...seen.values()]
}

const CANCELLED_FOR = 'سبب الإلغاء'

/** Every document, drafts first, then the last posted. */
export function allDocuments(
  receipts: readonly ReceiptLike[],
  batches: readonly BatchLike[],
  counts: readonly CountLike[] = [],
  returns: readonly SupplierReturn[] = [],
  loans: readonly Loan[] = [],
  settlements: readonly Settlement[] = [],
): StoreDocument[] {
  const settled = new Map<string, Settlement[]>()
  for (const s of settlements) {
    // What came is on a receipt of its own; the other two are the person's words.
    if (s.kind !== 'came') settled.set(s.receiptId, [...(settled.get(s.receiptId) ?? []), s])
  }
  const common = (d: DocBase) => ({
    status: d.status,
    businessDate: d.businessDate,
    cancelled: d.status === 'cancelled',
    postedMs: stamp(d.postedAt),
  })
  const fromReceipts = receipts.map((r): StoreDocument => ({
    ...common(r),
    key: `r-${r.id}`,
    kind: 'receipt',
    title: `استلام · إذن ${paperNo(r.deliveryNo)}`,
    ref: `إذن ${paperNo(r.deliveryNo)}`,
    party: r.supplier || 'من غير شركة',
    numbers: r.invoiceNo ? [r.invoiceNo] : [],
    notes: notesOf([
      ['طلب التوريد', r.supplyRequestNo],
      ['أمر التوريد', r.supplyOrderNo],
      [CANCELLED_FOR, r.cancelReason],
      ...r.lines.flatMap((l) => [
        ['سبب الفرق', l.diffReason] as const,
        ['ملاحظة الصلاحية', l.expiredReason] as const,
      ]),
      ...(settled.get(r.id) ?? []).map(
        (s) => [s.kind === 'credit' ? 'إشعار خصم' : 'سبب ترك الناقص', s.ref] as const,
      ),
    ]),
    items: r.lines.length,
    link: `/receive/${encodeURIComponent(r.id)}`,
  }))
  const fromBatches = batches.map((b): StoreDocument => ({
    ...common(b),
    key: `b-${b.id}`,
    kind: 'issue',
    title: `صرف · دفعة ${b.number}`,
    ref: `دفعة ${b.number}`,
    party: b.rep || 'من غير مندوب',
    numbers: b.permits ?? [],
    notes: notesOf([
      [CANCELLED_FOR, b.cancelReason],
      ...(b.issued ?? []).map((l) => ['سبب السالب', l.negativeReason] as const),
    ]),
    items: b.requested.length,
    link: `/issue/${encodeURIComponent(b.id)}`,
  }))
  const fromCounts = counts.map((c): StoreDocument => ({
    ...common(c),
    key: `c-${c.id}`,
    kind: 'count',
    title: 'جرد',
    ref: '',
    party: scopeLabel(c.scope),
    numbers: [],
    notes: notesOf([
      [CANCELLED_FOR, c.cancelReason],
      ...c.lines.map((l) => ['سبب الفرق', l.reason] as const),
    ]),
    items: c.lines.length,
    link: `/count/${encodeURIComponent(c.id)}`,
  }))
  // A return is never a draft: it is written when it is saved.
  const fromReturns = returns.map((r): StoreDocument => ({
    ...common({
      id: r.id,
      status: r.cancelled ? 'cancelled' : 'posted',
      businessDate: r.day,
      postedAt: r.postedAt,
    }),
    key: `s-${r.id}`,
    kind: 'return',
    title: `مرتجع للشركة · إذن ${r.number}`,
    ref: `إذن ${r.number}`,
    party: r.supplier || 'من غير شركة',
    numbers: [],
    notes: notesOf([
      ['السبب', r.reason],
      [CANCELLED_FOR, r.cancelReason],
    ]),
    items: r.lines.length,
    link: `/company-return/${encodeURIComponent(r.id)}`,
  }))
  // Its paybacks are permits too, but they have no page of their own: they are found on the loan.
  const fromLoans = loans.map((l): StoreDocument => {
    const word = l.side === 'lent' ? 'سلفة' : 'استلاف'
    return {
      ...common({
        id: l.id,
        status: l.cancelled ? 'cancelled' : 'posted',
        businessDate: l.day,
        postedAt: l.postedAt,
      }),
      key: `l-${l.id}`,
      kind: 'loan',
      title: `${word} · إذن ${l.number}`,
      ref: `إذن ${l.number}`,
      party: l.hospital || 'من غير مستشفى',
      numbers: [],
      notes: notesOf([
        // With nothing typed, the loan's own word stands in for the note.
        ['ملاحظة', l.note === word ? null : l.note],
        [CANCELLED_FOR, l.cancelReason],
        ...l.paybacks.flatMap((p) => [
          [l.side === 'lent' ? 'إذن الرجوع' : 'إذن الرد', String(p.number)] as const,
          [CANCELLED_FOR, p.cancelReason] as const,
        ]),
      ]),
      items: l.lines.length,
      link: `/loans/${encodeURIComponent(l.id)}`,
    }
  })
  return [...fromReceipts, ...fromBatches, ...fromCounts, ...fromReturns, ...fromLoans].sort(
    (a, b) => b.postedMs - a.postedMs,
  )
}

/** The posted and cancelled documents, last posted first. */
export const postedDocuments = (
  receipts: readonly ReceiptLike[],
  batches: readonly BatchLike[],
  counts: readonly CountLike[] = [],
): StoreDocument[] => allDocuments(receipts, batches, counts).filter((d) => d.status !== 'draft')

const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'ابريل',
  'مايو',
  'يونيو',
  'يوليو',
  'اغسطس',
  'سبتمبر',
  'اكتوبر',
  'نوفمبر',
  'ديسمبر',
].map(searchHay)

/**
 * Whether a typed word names the day or the month of a `YYYY-MM-DD` date: `23/12`, `23/12/2026`,
 * `12/2026` or the month's name. A bare number is never a date, so that looking for a permit's
 * number does not bring up a whole month.
 */
function namesDay(word: string, date: string): boolean {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number)
  if (MONTHS[month - 1] === searchHay(word)) return true
  const parts = /^(\d{1,4})[/-](\d{1,4})(?:[/-](\d{2}|\d{4}))?$/.exec(normalizeDigits(word))
  if (parts === null) return false
  const [, first = '', second = '', third] = parts
  if (second.length === 4) {
    return third === undefined && Number(first) === month && Number(second) === year
  }
  if (first.length > 2 || second.length > 2) return false
  if (Number(first) !== day || Number(second) !== month) return false
  return third === undefined || Number(third.length === 2 ? `20${third}` : third) === year
}

/** A text as the search reads it, and as names are compared: dots and hidden marks do not count. */
interface Hay {
  readonly plain: string
  readonly name: string
}

const hayOf = (text: string): Hay => ({
  plain: searchHay(text),
  name: text.split(/\s+/).map(nameKey).join(' '),
})

/** As typed, or the way item search reads it: a company may be named "المسامير". */
function holds(hay: Hay, word: string): boolean {
  if (hay.plain.includes(plainWord(word))) return true
  const key = nameKey(word)
  // Without its dot, 4.5 would be 45: a number is compared as it is typed.
  if (key !== '' && /\p{L}/u.test(word) && hay.name.includes(key)) return true
  const parts = searchWords(word)
  return parts.length > 0 && parts.every((p) => hay.plain.includes(p))
}

const typedWords = (text: string): string[] => text.split(/\s+/).filter((w) => w !== '')

const visibleText = (d: StoreDocument): string => [d.title, d.party, ...d.numbers].join(' ')

/** The papers do not change while the person types: each is folded once. */
const folded = new WeakMap<StoreDocument, Hay>()

function foldedOnce(d: StoreDocument, shown: () => string): Hay {
  const known = folded.get(d)
  if (known) return known
  const hay = hayOf([shown(), ...d.notes.map((n) => n.text)].join(' '))
  folded.set(d, hay)
  return hay
}

const documentHay = (d: StoreDocument): Hay => foldedOnce(d, () => visibleText(d))
const recordHay = (d: StoreDocument): Hay => foldedOnce(d, () => [d.party, ...d.numbers].join(' '))

/** Of one kind (null is all), with every typed word written on it or in its date. */
export function filterDocuments(
  documents: readonly StoreDocument[],
  kind: DocumentKind | null,
  text: string,
): StoreDocument[] {
  const typed = typedWords(text)
  return documents.filter(
    (d) =>
      (kind === null || d.kind === kind) &&
      typed.every((w) => holds(documentHay(d), w) || namesDay(w, d.businessDate)),
  )
}

/**
 * The ledger's own lines that a search finds, by who, which number or what note is on them. A date
 * alone brings none, or a month's name would bury the documents under its movements; nor does the
 * title, which says only what kind of line it is. Beside another word, both narrow the search.
 */
export function filterRecords(records: readonly StoreDocument[], text: string): StoreDocument[] {
  const typed = typedWords(text)
  if (typed.length === 0) return []
  return records.filter((d) => {
    let written = false
    const all = typed.every((w) => {
      if (holds(recordHay(d), w)) {
        written = true
        return true
      }
      return holds(kindHay(d), w) || namesDay(w, d.businessDate)
    })
    return all && written
  })
}

/** Few titles repeat over many lines: each is folded once. */
const kinds = new Map<string, Hay>()

/** What a ledger line is called: its title, and the words a number is asked for by. */
function kindHay(d: StoreDocument): Hay {
  const known = kinds.get(d.title)
  if (known) return known
  const hay = hayOf(`${d.title} إذن فاتورة رقم`)
  kinds.set(d.title, hay)
  return hay
}

const MAX_SHOWN_NOTES = 2

/** The notes that a paper was found by: those with a typed word that its line does not show. */
export function foundNotes(d: StoreDocument, text: string): DocumentNote[] {
  if (d.notes.length === 0) return []
  const visible = hayOf(visibleText(d))
  const unseen = typedWords(text).filter((w) => !holds(visible, w) && !namesDay(w, d.businessDate))
  if (unseen.length === 0) return []
  return d.notes
    .filter((n) => unseen.some((w) => holds(hayOf(n.text), w)))
    .slice(0, MAX_SHOWN_NOTES)
}
