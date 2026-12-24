import { collection, doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore'
import {
  filesToDelete,
  invoiceFileSchema,
  invoicePageSchema,
  type InvoicePage,
} from '../../domain/invoicePages'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchDelete, watchWrite } from '../sync'
import { listenCollection } from './shared'

/** Which receipts have photos of their invoice, without the pictures. */
export function subscribeInvoicePages(listener: Listener<InvoicePage>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'invoicePages'),
    invoicePageSchema,
    {
      onData: (rows, meta) =>
        listener.onData(
          rows.map((r) => r.value),
          meta,
        ),
      onError: listener.onError,
    },
    () => undefined,
  )
}

/** `offline`: it cannot be had now. `gone`: the server holds no such picture. */
export type InvoiceFile = { readonly url: string } | 'offline' | 'gone'

export async function readInvoiceFile(fileId: string): Promise<InvoiceFile> {
  const { db } = getFirebase()
  try {
    const snap = await getDoc(doc(db, 'invoiceFiles', fileId))
    const parsed = invoiceFileSchema.safeParse(snap.data())
    if (parsed.success) return { url: parsed.data.image }
    return snap.metadata.fromCache ? 'offline' : 'gone'
  } catch {
    return 'offline'
  }
}

/** A page and its picture together. Offline they wait on the device. */
export function addInvoicePage(receiptId: string, image: string, at: number): Promise<void> {
  const { db } = getFirebase()
  const id = crypto.randomUUID()
  const page: InvoicePage = { id, receiptId, fileId: id, at }
  const batch = writeBatch(db)
  batch.set(doc(db, 'invoiceFiles', id), { id, image, updatedAt: serverTimestamp() })
  batch.set(doc(db, 'invoicePages', id), page)
  return watchWrite(batch.commit())
}

/** The corrected copy of a receipt came with the same paper: it shows the same pictures. */
export function copyInvoicePages(pages: readonly InvoicePage[], receiptId: string): Promise<void> {
  if (pages.length === 0) return Promise.resolve()
  const { db } = getFirebase()
  const batch = writeBatch(db)
  for (const page of pages) {
    const id = crypto.randomUUID()
    batch.set(doc(db, 'invoicePages', id), { ...page, id, receiptId })
  }
  return watchWrite(batch.commit())
}

/** Deletes pages, and each picture that none of the other pages (of `all`) shows. */
export function deleteInvoicePages(
  pages: readonly InvoicePage[],
  all: readonly InvoicePage[],
): Promise<void> {
  if (pages.length === 0) return Promise.resolve()
  const { db } = getFirebase()
  const batch = writeBatch(db)
  for (const page of pages) batch.delete(doc(db, 'invoicePages', page.id))
  for (const id of filesToDelete(pages, all)) batch.delete(doc(db, 'invoiceFiles', id))
  return watchDelete(batch.commit())
}
