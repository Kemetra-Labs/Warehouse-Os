/** The photos of invoices and signed papers as files beside the backup: what each is called, and how it is found again. */
import { unmarked } from './itemLabel'
import { pagesByReceipt, type InvoicePage } from './invoicePages'
import { signedByDocument, type SignedPage, type Voucher } from './signedPapers'

export interface BackupPicture {
  readonly fileId: string
  readonly fileName: string
}

interface PaperOf {
  readonly id: string
  readonly supplier: string
  readonly invoiceNo: string
}

/** Windows refuses a path of over 260 characters, and the folder takes its share. */
const LABEL_CHARS = 60

const cleaned = (text: string): string =>
  [...unmarked(text)]
    .filter((c) => c.charCodeAt(0) >= 32)
    .join('')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()

const nameOf = (parts: readonly string[], n: number, fileId: string): string => {
  const label = parts
    .map(cleaned)
    .filter((part) => part !== '')
    .join(' ')
    .slice(0, LABEL_CHARS)
    .trim()
  return `${label} ورقة ${n} ${fileId}.jpg`
}

/**
 * Each picture once, whichever receipts show it. A person reads the start of the name; the program
 * reads the id at its end, so the rest can be renamed.
 */
export function backupPictures(
  pages: readonly InvoicePage[],
  receipts: readonly PaperOf[],
): BackupPicture[] {
  const papers = new Map(receipts.map((r) => [r.id, r]))
  const names = new Map<string, string>()
  for (const [receiptId, list] of pagesByReceipt(pages)) {
    const paper = papers.get(receiptId)
    list.forEach(({ fileId }, i) => {
      if (names.has(fileId)) return
      const label = [paper?.supplier ?? '', 'فاتورة', paper?.invoiceNo ?? '']
      names.set(fileId, nameOf(label, i + 1, fileId))
    })
  }
  return [...names].map(([fileId, fileName]) => ({ fileId, fileName }))
}

/** The photos of signed papers, named by their permit. The id ends the name, as above. */
export function signedPictures(
  pages: readonly SignedPage[],
  permits: readonly Pick<Voucher, 'docId' | 'title' | 'party'>[],
): BackupPicture[] {
  const papers = new Map(permits.map((v) => [v.docId, v]))
  return [...signedByDocument(pages)].flatMap(([docId, list]) => {
    const paper = papers.get(docId)
    const label = [paper?.title ?? 'إذن', paper?.party ?? '']
    return list.map(({ id }, i) => ({ fileId: id, fileName: nameOf(label, i + 1, id) }))
  })
}

/** The id at the end of a picture's name; null for any other file. */
export const pictureIdOf = (fileName: string): string | null =>
  /(?:^|\s)([^\s]+)\.jpe?g$/i.exec(fileName)?.[1] ?? null
