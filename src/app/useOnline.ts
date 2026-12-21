import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void): () => void {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}

const isOnline = (): boolean => navigator.onLine
const serverOnline = (): boolean => true

/**
 * Whether the browser thinks it has a network. Only a hint for the sync pill ("أوفلاين"): what was
 * sent is still decided by the server's acknowledgement, never by this.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline, serverOnline)
}
