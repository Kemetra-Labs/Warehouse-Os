import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

/* One flag for the whole page: a list that mounts while the paper is being made reads it too. */
let printing = false

function subscribe(changed: () => void): () => void {
  // `flushSync`, because the pages are made as soon as the event returns.
  const before = (): void => {
    printing = true
    flushSync(changed)
  }
  const after = (): void => {
    printing = false
    changed()
  }
  window.addEventListener('beforeprint', before)
  window.addEventListener('afterprint', after)
  return () => {
    window.removeEventListener('beforeprint', before)
    window.removeEventListener('afterprint', after)
  }
}

/** True while the browser is making paper. */
export const usePrinting = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => printing,
    () => false,
  )
