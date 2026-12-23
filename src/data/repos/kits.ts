import { collection, deleteDoc, doc, setDoc } from 'firebase/firestore'
import { kitSchema, type Kit } from '../../domain/kits'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchDelete, watchWrite } from '../sync'
import { listenCollection } from './shared'

/** The kits, all of them. One that cannot be read is left out. */
export function subscribeKits(listener: Listener<Kit>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'kits'),
    kitSchema,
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

/** Takes the place of the kit under its id. Offline it waits on the device. */
export function saveKit(kit: Kit): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(setDoc(doc(db, 'kits', kit.id), kit))
}

export function deleteKit(id: string): Promise<void> {
  const { db } = getFirebase()
  return watchDelete(deleteDoc(doc(db, 'kits', id)))
}
