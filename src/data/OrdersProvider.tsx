import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Order } from '../domain/orders'
import { subscribeOrders } from './repos/orders'
import { useSideCollection } from './useSideCollection'

export interface OrdersValue {
  /** Every order kept, one per item, those that arrived whole too. */
  readonly orders: readonly Order[]
  readonly loaded: boolean
  readonly confirmed: boolean
  /** The rules refuse orders: they were deployed before orders existed. */
  readonly denied: boolean
}

const NONE: OrdersValue = { orders: [], loaded: false, confirmed: false, denied: false }

const OrdersContext = createContext<OrdersValue>(NONE)

/** Outside the provider nothing is on order. */
export const useOrders = (): OrdersValue => useContext(OrdersContext)

export function OrdersProvider({ children }: { readonly children: ReactNode }) {
  const side = useSideCollection('orders', subscribeOrders)
  const value = useMemo<OrdersValue>(() => {
    const { rows, ...state } = side
    return { orders: rows, ...state }
  }, [side])
  return <OrdersContext.Provider value={value}>{children}</OrdersContext.Provider>
}
