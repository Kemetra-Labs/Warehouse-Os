import { scopeLabel } from './count'
import { toMillis } from './dates'
import { plainWord, searchHay, searchWords } from './search'

interface DocBase {
  readonly id: string
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly businessDate: string
  readonly postedAt: unknown
}

export interface ReceiptLike extends DocBase {
  readonly deliveryNo: string
  readonly supplier: string
  readonly invoiceNo?: string
  readonly supplyRequestNo?: string | null
  readonly supplyOrderNo?: string | null
  readonly lines: readonly unknown[]
}

export interface BatchLike extends DocBase {
  readonly number: number
  readonly rep: string
  readonly permits?: readonly string[]
  readonly requested: readonly unknown[]
}

export interface CountLike extends DocBase {
  readonly scope: string
  readonly lines: readonly unknown[]
}

export type DocumentKind = 'receipt' | 'issue' | 'count'

export interface StoreDocument {
  readonly key: string
  readonly kind: DocumentKind
  readonly status: DocBase['status']
  readonly title: string
  /** Its own number: the delivery permit or the issue batch; a count has none. */
  readonly ref: string
  /** The company, the representative, or what was counted. */
  readonly party: string
  /** The other numbers written on it: the patient permits, or the invoice. */
  readonly numbers: readonly string[]
  /** More numbers written on it, found by the search but not shown in the list. */
  readonly otherNumbers: readonly string[]
  readonly items: number
  readonly businessDate: string
  readonly cancelled: boolean
  readonly link: string
  readonly postedMs: number
}

/** A post the server has not stamped yet is the newest; so is a draft. */
const stamp = (at: unknown): number => toMillis(at) || Number.MAX_SAFE_INTEGER

/** Every document, drafts first, then the last posted. */
export function allDocuments(
  receipts: readonly ReceiptLike[],
  batches: readonly BatchLike[],
  counts: readonly CountLike[] = [],
): StoreDocument[] {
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
    title: `استلام · إذن ${r.deliveryNo || '—'}`,
    ref: `إذن ${r.deliveryNo || '—'}`,
    party: r.supplier || 'من غير شركة',
    numbers: r.invoiceNo ? [r.invoiceNo] : [],
    otherNumbers: [r.supplyRequestNo ?? '', r.supplyOrderNo ?? ''].filter((n) => n !== ''),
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
    otherNumbers: [],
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
    otherNumbers: [],
    items: c.lines.length,
    link: `/count/${encodeURIComponent(c.id)}`,
  }))
  return [...fromReceipts, ...fromBatches, ...fromCounts].sort((a, b) => b.postedMs - a.postedMs)
}

/** The posted and cancelled documents, last posted first. */
export const postedDocuments = (
  receipts: readonly ReceiptLike[],
  batches: readonly BatchLike[],
  counts: readonly CountLike[] = [],
): StoreDocument[] => allDocuments(receipts, batches, counts).filter((d) => d.status !== 'draft')

/** Of one kind (null is all), with every typed word in its title, party or numbers. */
export function filterDocuments(
  documents: readonly StoreDocument[],
  kind: DocumentKind | null,
  text: string,
): StoreDocument[] {
  const typed = text.split(/\s+/).filter((w) => w !== '')
  return documents.filter((d) => {
    if (kind !== null && d.kind !== kind) return false
    const hay = searchHay([d.title, d.party, ...d.numbers, ...d.otherNumbers].join(' '))
    // As typed, or the way item search reads it: a company may be named "المسامير".
    return typed.every((w) => {
      if (hay.includes(plainWord(w))) return true
      const parts = searchWords(w)
      return parts.length > 0 && parts.every((p) => hay.includes(p))
    })
  })
}
