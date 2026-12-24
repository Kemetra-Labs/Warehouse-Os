import { collection, deleteDoc, doc, setDoc, writeBatch } from 'firebase/firestore'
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

/** Firestore takes 500 writes in one batch. */
const PER_BATCH = 450

/**
 * Each takes the place of the item's order before it. `past`, the ones they replace, is
 * written first and apart: rules that do not take it yet must not refuse the orders with it.
 * Offline they wait on the device.
 */
export function saveOrders(
  orders: readonly Order[],
  past: readonly PastOrder[] = [],
): Promise<void> {
  const { db } = getFirebase()
  const commits: Promise<void>[] = []
  const write = <T extends object>(name: string, rows: readonly T[], id: (row: T) => string) => {
    for (let i = 0; i < rows.length; i += PER_BATCH) {
      const batch = writeBatch(db)
      for (const row of rows.slice(i, i + PER_BATCH)) batch.set(doc(db, name, id(row)), row)
      commits.push(watchWrite(batch.commit()))
    }
  }
  write('pastOrders', past, (p) => p.id)
  write('orders', orders, (o) => o.itemCode)
  return Promise.all(commits).then(() => undefined)
}

/** Takes an order off the list; with `past` it is put away, not forgotten. */
export function deleteOrder(itemCode: string, past?: PastOrder): Promise<void> {
  const { db } = getFirebase()
  // First and apart, as in `saveOrders`.
  const kept = past ? watchWrite(setDoc(doc(db, 'pastOrders', past.id), past)) : Promise.resolve()
  const gone = watchDelete(deleteDoc(doc(db, 'orders', itemCode)))
  return Promise.all([kept, gone]).then(() => undefined)
}
