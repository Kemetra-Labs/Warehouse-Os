import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { PastOrder } from '../domain/orders'
import { subscribePastOrders } from './repos/orders'
import { useSideCollection } from './useSideCollection'

export interface PastOrdersValue {
  /** The orders that are over. */
  readonly past: readonly PastOrder[]
  readonly loaded: boolean
  readonly confirmed: boolean
  /** The rules refuse them: they were deployed before orders were put away. */
  readonly denied: boolean
}

const NONE: PastOrdersValue = { past: [], loaded: false, confirmed: false, denied: false }

const PastOrdersContext = createContext<PastOrdersValue>(NONE)

/** Outside the provider no order was put away. */
export const usePastOrders = (): PastOrdersValue => useContext(PastOrdersContext)

export function PastOrdersProvider({ children }: { readonly children: ReactNode }) {
  const side = useSideCollection('pastOrders', subscribePastOrders)
  const value = useMemo<PastOrdersValue>(() => {
    const { rows, ...state } = side
    return { past: rows, ...state }
  }, [side])
  return <PastOrdersContext.Provider value={value}>{children}</PastOrdersContext.Provider>
}
