import { collection, deleteDoc, doc, serverTimestamp, writeBatch } from 'firebase/firestore'
import { orderSchema, type NewOrder, type Order } from '../../domain/orders'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchWrite } from '../sync'
import { listenCollection } from './shared'

/** What was ordered, all of it. An order that cannot be read is left out: its item shows none. */
export function subscribeOrders(listener: Listener<Order>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'orders'),
    orderSchema,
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

/** Firestore takes 500 writes in one batch. */
const PER_BATCH = 450

/** Each takes the place of the item's order before it. Offline they wait on the device. */
export function saveOrders(orders: readonly NewOrder[]): Promise<void> {
  const { db } = getFirebase()
  const commits: Promise<void>[] = []
  for (let i = 0; i < orders.length; i += PER_BATCH) {
    const batch = writeBatch(db)
    for (const o of orders.slice(i, i + PER_BATCH)) {
      batch.set(doc(db, 'orders', o.itemCode), { ...o, savedAt: serverTimestamp() })
    }
    commits.push(watchWrite(batch.commit()))
  }
  return Promise.all(commits).then(() => undefined)
}

export function deleteOrder(itemCode: string): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(deleteDoc(doc(db, 'orders', itemCode)))
}
