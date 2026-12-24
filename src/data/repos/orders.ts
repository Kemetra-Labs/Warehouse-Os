import { collection, deleteDoc, doc, writeBatch } from 'firebase/firestore'
import { orderSchema, pastOrderSchema, type Order, type PastOrder } from '../../domain/orders'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchDelete, watchWrite } from '../sync'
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

/** The orders put away, all of them. One that cannot be read is left out. */
export function subscribePastOrders(listener: Listener<PastOrder>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'pastOrders'),
    pastOrderSchema,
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

/** Firestore takes 500 writes in one batch, and an order may put another away. */
const PER_BATCH = 225

/**
 * Each takes the place of the item's order before it. Those of `past` that they replace are put
 * away in the same batch, so an order is never lost between the two. Offline they wait on the device.
 */
export function saveOrders(
  orders: readonly Order[],
  past: readonly PastOrder[] = [],
): Promise<void> {
  const replaced = new Map(past.map((p) => [p.itemCode, p]))
  const { db } = getFirebase()
  const commits: Promise<void>[] = []
  for (let i = 0; i < orders.length; i += PER_BATCH) {
    const batch = writeBatch(db)
    for (const o of orders.slice(i, i + PER_BATCH)) {
      batch.set(doc(db, 'orders', o.itemCode), o)
      const before = replaced.get(o.itemCode)
      if (before) batch.set(doc(db, 'pastOrders', before.id), before)
    }
    commits.push(watchWrite(batch.commit()))
  }
  return Promise.all(commits).then(() => undefined)
}

/** Takes an order off the list; with `past` it is put away, not forgotten. */
export function deleteOrder(itemCode: string, past?: PastOrder): Promise<void> {
  const { db } = getFirebase()
  const order = doc(db, 'orders', itemCode)
  if (!past) return watchDelete(deleteDoc(order))
  const batch = writeBatch(db)
  batch.set(doc(db, 'pastOrders', past.id), past)
  batch.delete(order)
  return watchDelete(batch.commit())
}
