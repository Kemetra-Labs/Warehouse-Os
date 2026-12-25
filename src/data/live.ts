/**
 * Whether the server is being heard now, collection by collection. That it was heard once since the
 * app opened (`confirmed`) says nothing after the laptop slept: what is held can miss a day's work.
 */
import { useSyncExternalStore } from 'react'

export function createLiveStore() {
  const silent = new Set<string>()
  const listeners = new Set<() => void>()
  return {
    /** `heard`: the last snapshot of this collection was the server's own. */
    report(name: string, heard: boolean): void {
      if (heard === !silent.has(name)) return
      if (heard) silent.delete(name)
      else silent.add(name)
      for (const l of [...listeners]) l()
    },
    getState: (): boolean => silent.size === 0,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export const liveStore = createLiveStore()
export const useLive = (): boolean => useSyncExternalStore(liveStore.subscribe, liveStore.getState)
