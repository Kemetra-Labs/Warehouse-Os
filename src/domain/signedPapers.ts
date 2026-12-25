/**
 * الورقة الموقّعة: a photo of a permit after it was signed, kept beside its document. As the photos of
 * an invoice, they are apart from the entry, which is never changed. They move no stock.
 */
import { z } from 'zod'
import { cairoToday } from './dates'
import { allDocuments, type BatchLike, type ReceiptLike } from './documents'
import { PAGE_LIMIT } from './invoicePages'
import type { Loan } from './loan'
import { JPEG } from './photos'
import type { SupplierReturn } from './supplierReturn'
import { voucherCode } from './voucherCode'

/** One photographed page. Every device holds all of these; the picture itself is read when shown. */
export const signedPageSchema = z.object({
  id: z.string().min(1).max(40),
  /** The document's own id; of a payment back on a loan, `paybackDocId`. */
  docId: z.string().min(1).max(100),
  /** When it was taken, in ms: pages show in this order. */
  at: z.number().int(),
})
export type SignedPage = z.infer<typeof signedPageSchema>

export const signedFileSchema = z.object({
  id: z.string().min(1),
  image: z.string().startsWith(JPEG).max(PAGE_LIMIT),
})

/** The pages of each document, the first taken first. */
export function signedByDocument(
  pages: readonly SignedPage[],
): ReadonlyMap<string, readonly SignedPage[]> {
  const out = new Map<string, SignedPage[]>()
  for (const p of [...pages].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) {
    const mine = out.get(p.docId)
    if (mine) mine.push(p)
    else out.set(p.docId, [p])
  }
  return out
}

/** A payment back is a permit of its own, on the page of its loan. Its movements start with this. */
export const paybackDocId = (loanId: string, paybackId: string): string =>
  `${loanId}-B-${paybackId}`

/** Where a document's signed paper is on its page: the page opens on it. */
export const signedAnchor = (docId: string): string => `signed-${docId}`

/** A permit's page, open on its signed paper. */
export const toSignedPaper = (v: Pick<Voucher, 'docId' | 'link'>): string =>
  `${v.link.split('#')[0] ?? ''}#${signedAnchor(v.docId)}`

/** A posted permit that is printed and signed. */
export interface Voucher {
  readonly docId: string
  /** The barcode on its paper. */
  readonly code: string
  /** "صرف · دفعة 12". */
  readonly title: string
  readonly party: string
  readonly businessDate: string
  readonly postedMs: number
  readonly cancelled: boolean
  readonly link: string
}

/** Every permit of the store that was posted, the last posted first. */
export function vouchers(
  receipts: readonly ReceiptLike[],
  batches: readonly BatchLike[],
  returns: readonly SupplierReturn[],
  loans: readonly Loan[],
): Voucher[] {
  const documents = allDocuments(receipts, batches, [], returns, loans)
    .filter((d) => d.status !== 'draft')
    .map((d): Voucher => {
      // The key is the kind's letter, a dash and the document's id.
      const docId = d.key.slice(d.key.indexOf('-') + 1)
      const { title, party, businessDate, postedMs, cancelled, link } = d
      const code = voucherCode(docId)
      return { docId, code, title, party, businessDate, postedMs, cancelled, link }
    })
  const paybacks = loans.flatMap((l) =>
    l.paybacks.map((p): Voucher => {
      const docId = paybackDocId(l.id, p.id)
      return {
        docId,
        code: voucherCode(docId),
        title: `${l.side === 'lent' ? 'رجوع سلفة' : 'رد استلاف'} · إذن ${p.number}`,
        party: l.hospital || 'من غير مستشفى',
        businessDate: p.day,
        postedMs: p.postedMs,
        cancelled: p.cancelled,
        // It has no page of its own: the loan's page opens on it.
        link: `/loans/${encodeURIComponent(l.id)}#${signedAnchor(docId)}`,
      }
    }),
  )
  return [...documents, ...paybacks].sort((a, b) => b.postedMs - a.postedMs)
}

/**
 * The day papers began to carry a barcode. What was posted before it is not asked for: its paper is
 * in the old files, and hundreds of them would bury the ones of this week.
 */
export const SIGNED_SINCE = '2026-12-25'

/** What was posted since and has no signed copy, the oldest first. A cancelled one needs none. */
export function unsignedVouchers(
  all: readonly Voucher[],
  signed: ReadonlyMap<string, readonly SignedPage[]>,
): Voucher[] {
  const since = (v: Voucher): boolean =>
    // One the server has not stamped yet was posted now.
    v.postedMs === Number.MAX_SAFE_INTEGER || cairoToday(new Date(v.postedMs)) >= SIGNED_SINCE
  return all.filter((v) => !v.cancelled && !signed.has(v.docId) && since(v)).reverse()
}

/** The name a downloaded page gets, without its ending. */
export const signedPageName = (name: string, n: number): string => `${name} موقّع ورقة ${n}`
