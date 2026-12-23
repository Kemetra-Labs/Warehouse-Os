import { createContext, useContext, useLayoutEffect } from 'react'

export interface PageBack {
  readonly to: string
  readonly label: string
}

export interface PageBar {
  readonly title: string
  readonly back?: PageBack
}

const PageBarContext = createContext<(bar: PageBar | null) => void>(() => undefined)

export const PageBarProvider = PageBarContext.Provider

/**
 * Names the screen for the phone's top bar, where the name and the way back share one line. The
 * screen's own heading takes `data-page-title` and its own way back `data-page-back`: the shell
 * takes both off the phone's screen while the bar says them.
 */
export function usePageBar(title: string, back?: PageBack): void {
  const set = useContext(PageBarContext)
  const to = back?.to
  const label = back?.label
  useLayoutEffect(() => {
    set({ title, ...(to !== undefined && label !== undefined ? { back: { to, label } } : {}) })
    return () => set(null)
  }, [set, title, to, label])
}
