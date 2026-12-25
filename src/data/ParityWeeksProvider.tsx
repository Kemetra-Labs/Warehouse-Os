import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { ParityWeek } from '../domain/parityWeeks'
import { subscribeParityWeeks } from './repos/parityWeeks'
import { useSideCollection } from './useSideCollection'

export interface ParityWeeksValue {
  readonly parityWeeks: readonly ParityWeek[]
  readonly loaded: boolean
  readonly confirmed: boolean
  /** The rules refuse them: they were deployed before comparisons were kept. */
  readonly denied: boolean
}

const NONE: ParityWeeksValue = { parityWeeks: [], loaded: false, confirmed: false, denied: false }

const ParityWeeksContext = createContext<ParityWeeksValue>(NONE)

/** Outside the provider no comparison was kept. */
export const useParityWeeks = (): ParityWeeksValue => useContext(ParityWeeksContext)

export function ParityWeeksProvider({ children }: { readonly children: ReactNode }) {
  const side = useSideCollection('parityWeeks', subscribeParityWeeks)
  const value = useMemo<ParityWeeksValue>(() => {
    const { rows, ...state } = side
    return { parityWeeks: rows, ...state }
  }, [side])
  return <ParityWeeksContext.Provider value={value}>{children}</ParityWeeksContext.Provider>
}
