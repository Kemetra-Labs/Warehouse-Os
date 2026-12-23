import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePrinting } from './usePrinting'

/**
 * Simple windowing for a long list that scrolls with the page: only the rows near the viewport
 * are rendered, with padding standing in for the rest. Rows may differ in height; each rendered
 * row is measured and remembered by its key, and a row not yet seen counts as `estimate`.
 */

/** Top of each row from the list's start, plus the total at the end (length = keys + 1). */
export function offsetsOf(
  keys: readonly string[],
  heights: ReadonlyMap<string, number>,
  estimate: number,
): number[] {
  const out = new Array<number>(keys.length + 1)
  let at = 0
  out[0] = 0
  keys.forEach((key, i) => {
    at += heights.get(key) ?? estimate
    out[i + 1] = at
  })
  return out
}

/** The first index whose row ends after `y` (binary search over the offsets). */
function firstEndingAfter(offsets: readonly number[], y: number): number {
  let lo = 0
  let hi = offsets.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((offsets[mid + 1] ?? Infinity) > y) hi = mid
    else lo = mid + 1
  }
  return lo
}

/**
 * The rows `[start, end)` that meet the band `[top, bottom)` (pixels from the list's start),
 * widened by `overscan` rows on each side and clamped to the list.
 */
export function rangeFor(
  offsets: readonly number[],
  top: number,
  bottom: number,
  overscan: number,
): { readonly start: number; readonly end: number } {
  const count = offsets.length - 1
  if (count <= 0) return { start: 0, end: 0 }
  const first = Math.min(count - 1, firstEndingAfter(offsets, Math.max(0, top)))
  let last = first
  while (last < count && (offsets[last] ?? 0) < bottom) last += 1
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, Math.max(last, first + 1) + overscan),
  }
}

interface Band {
  readonly top: number
  readonly bottom: number
}

const initialBand = (): Band => ({
  top: 0,
  bottom: typeof window === 'undefined' ? 800 : window.innerHeight,
})

export interface WindowedRows<E extends HTMLElement> {
  /** Attach to the element the rows sit in: its top is the list's start. */
  readonly attachList: (el: E | null) => void
  /** Attach to every rendered row, which must carry `data-key`. */
  readonly measureRow: (el: HTMLElement | null) => (() => void) | undefined
  readonly start: number
  readonly end: number
  /** Space for the rows above and below the window, in pixels. */
  readonly padStart: number
  readonly padEnd: number
}

export function useWindowedRows<E extends HTMLElement>(
  keys: readonly string[],
  estimate: number,
  overscan = 8,
): WindowedRows<E> {
  const [list, setList] = useState<E | null>(null)
  const [band, setBand] = useState<Band>(initialBand)
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map())

  // Follow the page's scroll and size; the list's own position is read from the DOM.
  useEffect(() => {
    if (!list) return
    let frame = 0
    const read = (): void => {
      frame = 0
      const top = -list.getBoundingClientRect().top
      const next = { top, bottom: top + window.innerHeight }
      setBand((b) =>
        Math.abs(b.top - next.top) < 1 && Math.abs(b.bottom - next.bottom) < 1 ? b : next,
      )
    }
    const schedule = (): void => {
      if (frame === 0) frame = window.requestAnimationFrame(read)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame !== 0) window.cancelAnimationFrame(frame)
    }
  }, [list, keys.length])

  const remember = useCallback((key: string, height: number): void => {
    if (!(height > 0)) return // not laid out (or a test DOM): keep the estimate
    setHeights((prev) => {
      if (Math.abs((prev.get(key) ?? -1) - height) < 0.5) return prev
      const next = new Map(prev)
      next.set(key, height)
      return next
    })
  }, [])

  const observer = useRef<ResizeObserver | null>(null)
  const measureRow = useCallback(
    (el: HTMLElement | null): (() => void) | undefined => {
      const key = el?.dataset.key
      if (!el || key === undefined) return undefined
      if (typeof ResizeObserver === 'undefined') {
        remember(key, el.getBoundingClientRect().height)
        return undefined
      }
      observer.current ??= new ResizeObserver((entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement
          const k = target.dataset.key
          if (k !== undefined) remember(k, target.getBoundingClientRect().height)
        }
      })
      const ro = observer.current
      ro.observe(el)
      return () => ro.unobserve(el)
    },
    [remember],
  )

  useEffect(() => () => observer.current?.disconnect(), [])

  const offsets = useMemo(() => offsetsOf(keys, heights, estimate), [keys, heights, estimate])
  const printing = usePrinting()
  const shown = rangeFor(offsets, band.top, band.bottom, overscan)
  const start = printing ? 0 : shown.start
  const end = printing ? keys.length : shown.end
  const total = offsets[offsets.length - 1] ?? 0
  return {
    attachList: setList,
    measureRow,
    start,
    end,
    padStart: printing ? 0 : (offsets[start] ?? 0),
    padEnd: printing ? 0 : Math.max(0, total - (offsets[end] ?? total)),
  }
}
