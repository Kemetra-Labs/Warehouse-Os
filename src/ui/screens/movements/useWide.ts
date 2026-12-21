import { useSyncExternalStore } from 'react'

/** The width at which the movements become a table (the laptop). */
export const WIDE_QUERY = '(min-width: 900px)'

const mediaOf = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(WIDE_QUERY)
    : null

function subscribe(onChange: () => void): () => void {
  const media = mediaOf()
  if (!media) return () => undefined
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

const snapshot = (): boolean => mediaOf()?.matches ?? false

/** True on a wide screen. Only one layout is rendered, so the hidden one costs nothing. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false)
}
