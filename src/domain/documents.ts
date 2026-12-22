import { scopeLabel } from './count'
import { toMillis } from './dates'

interface DocBase {
  readonly id: string
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly businessDate: string
  readonly postedAt: unknown
}

export interface ReceiptLike extends DocBase {
  readonly deliveryNo: string
  readonly supplier: string
  readonly lines: readonly unknown[]
}

export interface BatchLike extends DocBase {
  readonly number: number
  readonly rep: string
  readonly requested: readonly unknown[]
}

export interface CountLike extends DocBase {
  readonly scope: string
  readonly lines: readonly unknown[]
}

export interface PostedDocument {
  readonly key: string
  readonly kind: 'receipt' | 'issue' | 'count'
  readonly title: string
  /** The company, the representative, or what was counted. */
  readonly party: string
  readonly items: number
  readonly businessDate: string
  readonly cancelled: boolean
  readonly link: string
  readonly postedMs: number
}

/** A post the server has not stamped yet is the newest. */
const stamp = (at: unknown): number => toMillis(at) || Number.MAX_SAFE_INTEGER

/** The posted and cancelled documents, last posted first. */
export function postedDocuments(
  receipts: readonly ReceiptLike[],
  batches: readonly BatchLike[],
  counts: readonly CountLike[] = [],
): PostedDocument[] {
  const fromReceipts = receipts.map((r): PostedDocument & { readonly status: string } => ({
    key: `r-${r.id}`,
    kind: 'receipt',
    title: `استلام · إذن ${r.deliveryNo || '—'}`,
    party: r.supplier || 'من غير شركة',
    items: r.lines.length,
    businessDate: r.businessDate,
    cancelled: r.status === 'cancelled',
    link: `/receive/${encodeURIComponent(r.id)}`,
    postedMs: stamp(r.postedAt),
    status: r.status,
  }))
  const fromBatches = batches.map((b): PostedDocument & { readonly status: string } => ({
    key: `b-${b.id}`,
    kind: 'issue',
    title: `صرف · دفعة ${b.number}`,
    party: b.rep || 'من غير مندوب',
    items: b.requested.length,
    businessDate: b.businessDate,
    cancelled: b.status === 'cancelled',
    link: `/issue/${encodeURIComponent(b.id)}`,
    postedMs: stamp(b.postedAt),
    status: b.status,
  }))
  const fromCounts = counts.map((c): PostedDocument & { readonly status: string } => ({
    key: `c-${c.id}`,
    kind: 'count',
    title: 'جرد',
    party: scopeLabel(c.scope),
    items: c.lines.length,
    businessDate: c.businessDate,
    cancelled: c.status === 'cancelled',
    link: `/count/${encodeURIComponent(c.id)}`,
    postedMs: stamp(c.postedAt),
    status: c.status,
  }))
  return [...fromReceipts, ...fromBatches, ...fromCounts]
    .filter((d) => d.status !== 'draft')
    .sort((a, b) => b.postedMs - a.postedMs)
    .map(({ status: _status, ...doc }) => doc)
}
