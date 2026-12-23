import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Settlement } from '../domain/missing'
import { subscribeSettlements } from './repos/settlements'
import { useSideCollection } from './useSideCollection'

export interface SettlementsValue {
  readonly settlements: readonly Settlement[]
  readonly loaded: boolean
  readonly confirmed: boolean
  /** The rules refuse them: they were deployed before settlements existed. */
  readonly denied: boolean
}

const NONE: SettlementsValue = {
  settlements: [],
  loaded: false,
  confirmed: false,
  denied: false,
}

const SettlementsContext = createContext<SettlementsValue>(NONE)

/** Outside the provider nothing was settled. */
export const useSettlements = (): SettlementsValue => useContext(SettlementsContext)

export function SettlementsProvider({ children }: { readonly children: ReactNode }) {
  const side = useSideCollection('settlements', subscribeSettlements)
  const value = useMemo<SettlementsValue>(() => {
    const { rows, ...state } = side
    return { settlements: rows, ...state }
  }, [side])
  return <SettlementsContext.Provider value={value}>{children}</SettlementsContext.Provider>
}
