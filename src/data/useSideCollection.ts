import { useEffect, useState } from 'react'
import type { Listener, Unsubscribe } from './listener'
import { liveStore } from './live'
import { syncStore } from './sync'

export interface SideCollection<T> {
  readonly rows: readonly T[]
  /** False until they are known: none seen yet does not mean there are none. */
  readonly loaded: boolean
  /** The server itself has answered: these are all there are. */
  readonly confirmed: boolean
  /** The rules refuse them: they were deployed before this collection existed. */
  readonly denied: boolean
}

const NOTHING = { rows: [], loaded: false, confirmed: false, denied: false } as const

/**
 * A collection with a listener of its own, apart from the store's data: nothing waits for it, and
 * when it cannot be read (rules deployed before it existed) every screen still works without it.
 * `subscribe` must be a stable function.
 */
export function useSideCollection<T>(
  name: string,
  subscribe: (listener: Listener<T>) => Unsubscribe,
): SideCollection<T> {
  const [value, setValue] = useState<SideCollection<T>>(NOTHING)
  const [stopped, setStopped] = useState(false)
  useEffect(() => {
    if (stopped) return
    const off = subscribe({
      onData: (rows, meta) => {
        syncStore.reportPending(name, meta.pendingCount)
        liveStore.report(name, !meta.fromCache)
        setValue((prev) => ({
          rows,
          // An empty cache is not an answer: the server has not been heard yet.
          loaded: prev.loaded || rows.length > 0 || !meta.fromCache,
          confirmed: prev.confirmed || !meta.fromCache,
          denied: false,
        }))
      },
      onError: (error) => {
        syncStore.reportPending(name, 0)
        const denied = error.kind === 'denied'
        setValue((prev) => (denied ? { ...NOTHING, denied } : { ...prev, confirmed: false }))
        setStopped(true)
      },
    })
    return () => {
      off()
      syncStore.reportPending(name, 0)
      liveStore.report(name, true)
    }
  }, [name, subscribe, stopped])
  useEffect(() => {
    // A listener that was refused never speaks again: listen anew when the person comes back, so
    // the collection appears once the rules are deployed.
    if (!stopped) return
    const again = (): void => {
      if (document.visibilityState === 'visible') setStopped(false)
    }
    const events = ['focus', 'online'] as const
    for (const e of events) window.addEventListener(e, again)
    document.addEventListener('visibilitychange', again)
    return () => {
      for (const e of events) window.removeEventListener(e, again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [stopped])
  return value
}
