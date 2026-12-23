import { useSyncExternalStore } from 'react'

export type SyncKind = 'synced' | 'pending' | 'failed' | 'unreadable'

export interface SyncState {
  readonly kind: SyncKind
  readonly count: number
}

/**
 * Failed entries win over all; then documents that could not be read, then pending writes.
 * `rejected` counts writes the server refused that never went through the outbox (draft autosave,
 * item edit, settings); `invalid` counts stored documents the app could not read (never dropped
 * silently, and never called a failed send: they are on the server).
 */
export function deriveSyncState(
  pending: number,
  failed: number,
  rejected = 0,
  invalid = 0,
): SyncState {
  if (failed + rejected > 0) return { kind: 'failed', count: failed + rejected }
  if (invalid > 0) return { kind: 'unreadable', count: invalid }
  if (pending > 0) return { kind: 'pending', count: pending }
  return { kind: 'synced', count: 0 }
}

export function syncLabel(state: SyncState): string {
  if (state.kind === 'failed') return 'فشل الإرسال'
  if (state.kind === 'unreadable') return 'محتاج مراجعة'
  if (state.kind === 'pending') return `${state.count} مستنية النت`
  return 'متزامن'
}

export interface SyncStore {
  reportPending(source: string, count: number): void
  /**
   * A document is being deleted. It has left every snapshot, so no pending count holds it. The
   * returned function says the server has answered.
   */
  startDelete(): () => void
  /** Writes of an earlier session still wait. How many is not known: at least one is shown. */
  reportEarlier(waiting: boolean): void
  reportFailed(count: number): void
  /** Stored documents that failed to parse, as of the latest snapshots. */
  reportInvalid(count: number): void
  /** The server refused a write that has no outbox entry. Stays, also after a reload, until `clearRejected`. */
  reportRejected(): void
  clearRejected(): void
  /** Refused writes not yet dismissed. */
  rejectedCount(): number
  /** Writes waiting for the server, also when the state shown is another one. */
  pendingCount(): number
  getState(): SyncState
  subscribe(listener: () => void): () => void
}

export interface SyncStoreOptions {
  /** How long "synced" is held back so rapid pending/synced flips do not flicker. */
  readonly debounceMs?: number
  /** Where the number of refused writes is kept, so that closing the app does not forget them. */
  readonly storage?: Storage | null
}

const REJECTED_KEY = 'warehouse.refusedWrites.v1'

function readRejected(storage: Storage | null): number {
  try {
    const n = Number(storage?.getItem(REJECTED_KEY) ?? 0)
    return Number.isSafeInteger(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

function keepRejected(storage: Storage | null, count: number): void {
  try {
    if (count === 0) storage?.removeItem(REJECTED_KEY)
    else storage?.setItem(REJECTED_KEY, String(count))
  } catch {
    // Storage is blocked or full: it is shown until the app closes.
  }
}

function deviceStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

const DEFAULT_DEBOUNCE_MS = 400

function same(a: SyncState, b: SyncState): boolean {
  return a.kind === b.kind && a.count === b.count
}

export function createSyncStore(options: SyncStoreOptions = {}): SyncStore {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
  const pendingBySource = new Map<string, number>()
  const listeners = new Set<() => void>()
  const storage = options.storage ?? null
  let deletes = 0
  let earlier = false
  let failed = 0
  let rejected = readRejected(storage)
  let invalid = 0
  let shown: SyncState = deriveSyncState(0, 0, rejected)
  let timer: ReturnType<typeof setTimeout> | null = null

  const waiting = (): number => {
    let pending = deletes
    for (const n of pendingBySource.values()) pending += n
    return Math.max(pending, earlier ? 1 : 0)
  }

  const raw = (): SyncState => {
    return deriveSyncState(waiting(), failed, rejected, invalid)
  }

  const show = (next: SyncState): void => {
    if (same(next, shown)) return
    shown = next
    for (const l of [...listeners]) l()
  }

  const clearTimer = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const update = (): void => {
    const next = raw()
    if (next.kind !== 'synced') {
      clearTimer()
      show(next)
    } else if (shown.kind !== 'synced' && timer === null) {
      timer = setTimeout(() => {
        timer = null
        show(raw())
      }, debounceMs)
    }
  }

  if (storage) {
    // Another tab was refused a write, or its refusals were dismissed there.
    window.addEventListener('storage', (e) => {
      if (e.key !== REJECTED_KEY && e.key !== null) return
      rejected = readRejected(storage)
      update()
    })
  }

  return {
    reportPending(source, count) {
      pendingBySource.set(source, count)
      update()
    },
    startDelete() {
      deletes += 1
      update()
      let open = true
      return () => {
        if (!open) return
        open = false
        deletes -= 1
        update()
      }
    },
    reportEarlier(waiting) {
      earlier = waiting
      update()
    },
    reportFailed(count) {
      failed = count
      update()
    },
    reportInvalid(count) {
      invalid = count
      update()
    },
    reportRejected() {
      rejected += 1
      keepRejected(storage, rejected)
      update()
    },
    clearRejected() {
      rejected = 0
      keepRejected(storage, 0)
      update()
    },
    rejectedCount: () => rejected,
    pendingCount: waiting,
    getState: () => shown,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

/** App-wide store, fed by the data provider. */
export const syncStore: SyncStore = createSyncStore({ storage: deviceStorage() })

/**
 * Passes a Firestore write through, and tells the sync pill when the server refuses it. Firestore
 * undoes a refused offline write locally, so without this the pill would turn green over a
 * change that is gone.
 */
export function watchWrite<T>(write: Promise<T>, store: SyncStore = syncStore): Promise<T> {
  write.catch(() => store.reportRejected())
  return write
}

/** `watchWrite` for a delete: it also counts as waiting until the server answers. */
export function watchDelete<T>(write: Promise<T>, store: SyncStore = syncStore): Promise<T> {
  const answered = store.startDelete()
  write.then(answered, answered)
  return watchWrite(write, store)
}

/** Long enough that a start with nothing waiting shows no waiting writes in passing. */
const EARLIER_AFTER_MS = 2_000
const ASK_AGAIN_MS = 20_000

/**
 * At start: what an earlier session left waiting. A pending edit shows in the snapshots, but a
 * pending delete shows nowhere. `waitForAll` resolves once the server has answered every write
 * that waits now, at once when none does. It is asked again until it does: a second tab is not
 * told when the first one's writes land, and a failed read says nothing about what waits.
 * Returns a function that stops it.
 */
export function watchEarlierWrites(
  waitForAll: () => Promise<void>,
  store: SyncStore = syncStore,
): () => void {
  let over = false
  const stop = (): void => {
    if (over) return
    over = true
    clearTimeout(timer)
    clearInterval(again)
    store.reportEarlier(false)
  }
  const ask = (): void => void waitForAll().then(stop, () => undefined)
  const timer = setTimeout(() => store.reportEarlier(true), EARLIER_AFTER_MS)
  // Offline nothing can have landed.
  const again = setInterval(() => navigator.onLine && ask(), ASK_AGAIN_MS)
  ask()
  return stop
}

export function useSyncState(store: SyncStore = syncStore): SyncState {
  return useSyncExternalStore(store.subscribe, store.getState)
}
