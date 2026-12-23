import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { sortKits, type Kit } from '../domain/kits'
import { subscribeKits } from './repos/kits'
import { useSideCollection } from './useSideCollection'

export interface KitsValue {
  /** By name. */
  readonly kits: readonly Kit[]
  readonly loaded: boolean
  readonly confirmed: boolean
  /** The rules refuse kits: they were deployed before kits existed. */
  readonly denied: boolean
}

const NONE: KitsValue = { kits: [], loaded: false, confirmed: false, denied: false }

const KitsContext = createContext<KitsValue>(NONE)

/** Outside the provider there is no kit. */
export const useKits = (): KitsValue => useContext(KitsContext)

export function KitsProvider({ children }: { readonly children: ReactNode }) {
  const side = useSideCollection('kits', subscribeKits)
  const value = useMemo<KitsValue>(() => {
    const { rows, ...state } = side
    return { kits: sortKits(rows), ...state }
  }, [side])
  return <KitsContext.Provider value={value}>{children}</KitsContext.Provider>
}
