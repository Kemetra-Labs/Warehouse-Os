import { collection, deleteDoc, doc, setDoc } from 'firebase/firestore'
import { settlementSchema, type Settlement } from '../../domain/missing'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchDelete, watchWrite } from '../sync'
import { listenCollection } from './shared'

/** What closed missing pieces, all of it. One that cannot be read is left out. */
export function subscribeSettlements(listener: Listener<Settlement>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'settlements'),
    settlementSchema,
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

/** Written once under its own id, never changed. Offline it waits on the device. */
export function addSettlement(settlement: Settlement): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(setDoc(doc(db, 'settlements', settlement.id), settlement))
}

export function removeSettlement(id: string): Promise<void> {
  const { db } = getFirebase()
  return watchDelete(deleteDoc(doc(db, 'settlements', id)))
}
