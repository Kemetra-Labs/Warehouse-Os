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
  /** The picture. The corrected copy of a receipt shares it with the cancelled one. */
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

/** The pictures that no page is left to show once `gone` are deleted. */
export function filesToDelete(
  gone: readonly InvoicePage[],
  all: readonly InvoicePage[],
): readonly string[] {
  const goneIds = new Set(gone.map((p) => p.id))
  const kept = new Set(all.filter((p) => !goneIds.has(p.id)).map((p) => p.fileId))
  return [...new Set(gone.map((p) => p.fileId))].filter((id) => !kept.has(id))
}

/** The name a downloaded page gets, without its ending. */
export const pageName = (invoiceNo: string, n: number): string =>
  ['فاتورة', invoiceNo.trim(), 'ورقة', n].filter((part) => part !== '').join(' ')
