import { useSyncExternalStore } from 'react'
import { cairoToday } from '../domain/dates'

/** How long after midnight a screen left open may still show the day before. */
const CHECK_EVERY_MS = 30_000

/*
 * Not on `beforeprint`: by then `useKeptTail` has already copied the end of the table, and a new
 * day would redraw the rows behind that copy.
 */
function subscribe(changed: () => void): () => void {
  const timer = setInterval(changed, CHECK_EVERY_MS)
  // A phone holds timers back while the app is away, so the day is read again on the way back.
  document.addEventListener('visibilitychange', changed)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', changed)
  }
}

/** Today in Cairo, and tomorrow once midnight passes with the screen still open. */
export const useCairoToday = (): string =>
  useSyncExternalStore(
    subscribe,
    () => cairoToday(),
    () => cairoToday(),
  )
