import {
  collection,
  doc,
  getDoc,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
} from '../firestore'
import { signedFileSchema, signedPageSchema, type SignedPage } from '../../domain/signedPapers'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchDelete, watchWrite } from '../sync'
import type { PageFile } from './invoicePages'
import { listenCollection } from './shared'

/** Which documents have a photo of their signed paper, without the pictures. */
export function subscribeSignedPages(listener: Listener<SignedPage>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'signedPages'),
    signedPageSchema,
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
export async function serverSignedPages(): Promise<readonly SignedPage[]> {
  const snap = await getDocsFromServer(collection(getFirebase().db, 'signedPages'))
  return snap.docs.flatMap((d) => {
    const parsed = signedPageSchema.safeParse(d.data())
    return parsed.success ? [parsed.data] : []
  })
}

export async function readSignedFile(id: string): Promise<PageFile> {
  const { db } = getFirebase()
  try {
    const snap = await getDoc(doc(db, 'signedFiles', id))
    const parsed = signedFileSchema.safeParse(snap.data())
    if (parsed.success) return { url: parsed.data.image }
    return snap.metadata.fromCache ? 'offline' : 'gone'
  } catch {
    return 'offline'
  }
}

/** A page and its picture together. Offline they wait on the device. */
export function addSignedPage(docId: string, image: string, at: number): Promise<void> {
  const { db } = getFirebase()
  const id = crypto.randomUUID()
  const page: SignedPage = { id, docId, at }
  const batch = writeBatch(db)
  batch.set(doc(db, 'signedFiles', id), { id, docId, image, updatedAt: serverTimestamp() })
  batch.set(doc(db, 'signedPages', id), page)
  return watchWrite(batch.commit())
}

export function deleteSignedPage(id: string): Promise<void> {
  const { db } = getFirebase()
  const batch = writeBatch(db)
  batch.delete(doc(db, 'signedPages', id))
  batch.delete(doc(db, 'signedFiles', id))
  return watchDelete(batch.commit())
}
