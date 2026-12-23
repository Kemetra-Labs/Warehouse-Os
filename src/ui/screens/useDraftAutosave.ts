import { useCallback, useEffect, useRef } from 'react'

const SAVE_DELAY_MS = 500

/** What a kind of document needs to be autosaved: where to write it, and when it is still empty. */
export interface AutosaveAdapter<T> {
  readonly save: (id: string, draft: T) => Promise<void>
  readonly isBlank: (draft: T) => boolean
}

export interface DraftAutosave<T> {
  /** Saves `draft` shortly after the last call, so typing does not write on every key. */
  schedule(draft: T): void
  /** Stops saving, for the moment a post is in flight (rules refuse writes to a posted receipt). */
  pause(): void
  resume(): void
}

/**
 * Keeps the draft in Firestore (offline-first: the write queues locally, never awaited by the
 * UI). A new document with nothing in it is not saved until it first had something. Leaving the screen, or the app going to
 * the background, saves what is pending.
 * `adapter` must be a stable reference (a module constant). `onSaved` runs when a write is handed
 * over, but not for the one made while leaving.
 */
export function useDraftAutosave<T>(
  id: string,
  skipBlank: boolean,
  adapter: AutosaveAdapter<T>,
  onSaved?: () => void,
): DraftAutosave<T> {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef<T | null>(null)
  const paused = useRef(false)
  // Once a new document is saved, emptying it again must be saved too, or the old lines return.
  const savedOnce = useRef(false)

  const clear = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }, [])

  const told = useRef(onSaved)
  useEffect(() => {
    told.current = onSaved
  })
  /** False once the screen has left. React cleans a parent's effects before its children's. */
  const alive = useRef(true)

  const flush = useCallback((): void => {
    clear()
    const draft = latest.current
    latest.current = null
    if (draft === null || paused.current) return
    if (skipBlank && !savedOnce.current && adapter.isBlank(draft)) return
    savedOnce.current = true
    adapter.save(id, draft).catch(() => undefined) // a refusal shows up in the sync pill
    if (alive.current) told.current?.()
  }, [id, skipBlank, adapter, clear])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      flush()
    }
  }, [flush])

  // A phone may freeze or close a backgrounded app before the timer fires: save at once instead.
  useEffect(() => {
    const onHidden = (): void => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => document.removeEventListener('visibilitychange', onHidden)
  }, [flush])

  return {
    schedule: useCallback(
      (draft) => {
        latest.current = draft
        clear()
        // A child that writes while leaving (the receive screen joining its open line) comes
        // after this hook's own cleanup: no timer would ever be flushed, so save at once.
        if (!alive.current) return flush()
        timer.current = setTimeout(flush, SAVE_DELAY_MS)
      },
      [clear, flush],
    ),
    pause: useCallback(() => {
      paused.current = true
      latest.current = null
      clear()
    }, [clear]),
    resume: useCallback(() => {
      paused.current = false
    }, []),
  }
}
