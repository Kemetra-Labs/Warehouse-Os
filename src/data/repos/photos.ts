import { collection, doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore'
import {
  largePhotoSchema,
  smallPhotoSchema,
  type PhotoPair,
  type SmallPhoto,
} from '../../domain/photos'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchDelete, watchWrite } from '../sync'
import { listenCollection } from './shared'

/** The small photos, all of them. One that cannot be read is left out: its item shows none. */
export function subscribePhotos(listener: Listener<SmallPhoto>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'photos'),
    smallPhotoSchema,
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

/**
 * The large photo of this version; null when there is none, or when the device is offline and holds
 * none, or an older one.
 */
export async function readLargePhoto(code: string, version: string): Promise<string | null> {
  const { db } = getFirebase()
  try {
    const parsed = largePhotoSchema.safeParse((await getDoc(doc(db, 'photoFiles', code))).data())
    return parsed.success && parsed.data.version === version ? parsed.data.large : null
  } catch {
    return null
  }
}

/** Both sizes together, in place of the ones before. Offline they wait on the device. */
export function savePhoto(code: string, photo: PhotoPair): Promise<void> {
  const { db } = getFirebase()
  const stamp = { itemCode: code, version: crypto.randomUUID(), updatedAt: serverTimestamp() }
  const batch = writeBatch(db)
  batch.set(doc(db, 'photos', code), { ...stamp, small: photo.small })
  batch.set(doc(db, 'photoFiles', code), { ...stamp, large: photo.large })
  return watchWrite(batch.commit())
}

export function deletePhoto(code: string): Promise<void> {
  const { db } = getFirebase()
  const batch = writeBatch(db)
  batch.delete(doc(db, 'photos', code))
  batch.delete(doc(db, 'photoFiles', code))
  return watchDelete(batch.commit())
}
