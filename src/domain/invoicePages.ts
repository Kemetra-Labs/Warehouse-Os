/**
 * صور فاتورة الشركة: photos of the paper a delivery came with, kept beside its receipt. They are apart
 * from the entry, which is never changed, so one can be added after posting. They move no stock.
 */
import { z } from 'zod'
import { JPEG } from './photos'

/** In characters, as the rules have it. A document holds 1 MiB at most. */
export const PAGE_LIMIT = 600_000

/** One photographed page. Every device holds all of these; the picture itself is read when shown. */
export const invoicePageSchema = z.object({
  id: z.string().min(1).max(40),
  receiptId: z.string().min(1).max(100),
  /** The picture: of the same id, or in a corrected copy that of the page it was copied from. */
  fileId: z.string().min(1).max(40),
  /** When it was taken, in ms: pages show in this order. */
  at: z.number().int(),
})
export type InvoicePage = z.infer<typeof invoicePageSchema>

export const invoiceFileSchema = z.object({
  id: z.string().min(1),
  image: z.string().startsWith(JPEG).max(PAGE_LIMIT),
})

/** The pages of each receipt, the first taken first. */
export function pagesByReceipt(
  pages: readonly InvoicePage[],
): ReadonlyMap<string, readonly InvoicePage[]> {
  const out = new Map<string, InvoicePage[]>()
  for (const p of [...pages].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) {
    const mine = out.get(p.receiptId)
    if (mine) mine.push(p)
    else out.set(p.receiptId, [p])
  }
  return out
}

/**
 * Whether the picture goes with the page. A corrected copy only borrows it: it stays with the
 * cancelled receipt it was taken for, whose photos are never deleted.
 */
export const ownsPicture = (page: InvoicePage): boolean => page.fileId === page.id

/** The name a downloaded page gets, without its ending. */
export const pageName = (invoiceNo: string, n: number): string =>
  ['فاتورة', invoiceNo.trim(), 'ورقة', n].filter((part) => part !== '').join(' ')
