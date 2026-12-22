import { useSyncExternalStore } from 'react'

/** The width at which the movements become a table (the laptop). */
export const WIDE_QUERY = '(min-width: 900px)'
/** Room for a table with a panel beside it, the rail included. The same width as in the CSS. */
export const DESK_QUERY = '(min-width: 1200px)'

const mediaOf = (query: string): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query)
    : null

function mediaStore(query: string) {
  return {
    subscribe(onChange: () => void): () => void {
      const media = mediaOf(query)
      if (!media) return () => undefined
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    snapshot: (): boolean => mediaOf(query)?.matches ?? false,
  }
}

const wide = mediaStore(WIDE_QUERY)
const desk = mediaStore(DESK_QUERY)

/** True on a wide screen. Only one layout is rendered, so the hidden one costs nothing. */
export function useWide(): boolean {
  return useSyncExternalStore(wide.subscribe, wide.snapshot, () => false)
}

/** True where issuing and receiving are a table with a summary beside it, worked from the keyboard. */
export function useDesk(): boolean {
  return useSyncExternalStore(desk.subscribe, desk.snapshot, () => false)
}
