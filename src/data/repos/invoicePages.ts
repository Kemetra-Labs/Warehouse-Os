import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Query,
  type QuerySnapshot,
} from '../firestore'
import {
  invoiceFileSchema,
  invoicePageSchema,
  ownsPicture,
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

/** All of them as the server holds them, for a restore. */
export const serverInvoicePages = async (): Promise<readonly InvoicePage[]> =>
  readPages(await getDocsFromServer(query(collection(getFirebase().db, 'invoicePages'))))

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
  batch.set(doc(db, 'invoiceFiles', id), { id, receiptId, image, updatedAt: serverTimestamp() })
  batch.set(doc(db, 'invoicePages', id), page)
  return watchWrite(batch.commit())
}

const pagesOf = (receiptId: string): Query =>
  query(collection(getFirebase().db, 'invoicePages'), where('receiptId', '==', receiptId))

const readPages = (snap: QuerySnapshot): InvoicePage[] =>
  snap.docs.flatMap((d) => {
    const parsed = invoicePageSchema.safeParse(d.data())
    return parsed.success ? [parsed.data] : []
  })

/**
 * The corrected copy of a cancelled receipt came with the same paper: it shows the same pictures. Each
 * page is a write of its own, so one whose picture is gone (the rules refuse it) keeps no other back.
 */
export async function copyInvoicePages(fromReceipt: string, toReceipt: string): Promise<void> {
  const { db } = getFirebase()
  // The device holds them all, once heard: a weak network must not hold the copy back.
  const cached = readPages(await getDocsFromCache(pagesOf(fromReceipt)))
  const pages = cached.length > 0 ? cached : readPages(await getDocs(pagesOf(fromReceipt)))
  await Promise.all(
    pages.map((page) => {
      const id = crypto.randomUUID()
      const batch = writeBatch(db)
      batch.set(doc(db, 'invoicePages', id), { ...page, id, receiptId: toReceipt })
      return watchWrite(batch.commit())
    }),
  )
}

/** Deletes one page. The rules refuse it once its receipt is cancelled, whatever this device knows. */
export function deleteInvoicePage(page: InvoicePage): Promise<void> {
  const { db } = getFirebase()
  const batch = writeBatch(db)
  batch.delete(doc(db, 'invoicePages', page.id))
  if (ownsPicture(page)) batch.delete(doc(db, 'invoiceFiles', page.id))
  return watchDelete(batch.commit())
}

/**
 * Deletes the pages of a deleted draft, unless the server says it was posted: they are then the
 * receipt's. A transaction, so a posting that lands meanwhile stops it; offline it does nothing, and
 * the pages stay where nothing shows them.
 */
export async function deleteDraftPages(draftId: string): Promise<void> {
  const { db } = getFirebase()
  const pages = readPages(await getDocsFromServer(pagesOf(draftId)))
  if (pages.length === 0) return
  await runTransaction(db, async (tx) => {
    if ((await tx.get(doc(db, 'entries', draftId))).exists()) return
    for (const page of pages) {
      tx.delete(doc(db, 'invoicePages', page.id))
      if (ownsPicture(page)) tx.delete(doc(db, 'invoiceFiles', page.id))
    }
  })
}
