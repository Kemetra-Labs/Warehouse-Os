import { latestLines, type CountDraft } from '../domain/count'
import { countLineSchema, type CountLine } from '../domain/types'
import { z } from 'zod'

/**
 * What was counted on this device, until the count is posted with it. The database drops a write
 * that the server refuses, and a device that was offline can post or delete the count without
 * lines that the server already had: an hour of counting must not go with either.
 */
const KEY = 'warehouse.heldCounts.v1'

/** A count that nobody touched for this long is let go. */
const KEEP_MS = 60 * 86_400_000

const heldSchema = z.record(
  z.string(),
  z.object({
    businessDate: z.string(),
    scope: z.string(),
    lines: z.array(countLineSchema),
  }),
)

export type HeldCounts = Readonly<Record<string, CountDraft>>

export interface HeldCountStore {
  getState(): HeldCounts
  /** Keeps the lines of `draft`, over older ones of the same items. */
  hold(id: string, draft: CountDraft): void
  /** Lines of the open count: one that is later than what is held of its item takes its place. */
  follow(id: string, lines: readonly CountLine[]): void
  discard(id: string): void
  subscribe(listener: () => void): () => void
}

function load(storage: Storage | null, now: number): HeldCounts {
  try {
    const parsed = heldSchema.safeParse(JSON.parse(storage?.getItem(KEY) ?? '{}'))
    if (!parsed.success) return {}
    const fresh = Object.entries(parsed.data).filter(([, c]) =>
      c.lines.some((l) => l.countedAtMs > now - KEEP_MS),
    )
    return Object.fromEntries(fresh)
  } catch {
    return {}
  }
}

export function createHeldCounts(
  storage: Storage | null,
  now: () => number = Date.now,
): HeldCountStore {
  let state = load(storage, now())
  /** False once a write failed: from then on the memory is all there is. */
  let kept = storage !== null
  const listeners = new Set<() => void>()
  /** Another tab may have written since: its counts are not to be overwritten. */
  const refresh = (): void => {
    if (kept) state = load(storage, now())
  }
  const tell = (): void => [...listeners].forEach((l) => l())
  const set = (id: string, held: CountDraft | null): void => {
    const { [id]: _old, ...rest } = state
    state = held ? { ...rest, [id]: held } : rest
    try {
      storage?.setItem(KEY, JSON.stringify(state))
    } catch {
      // Storage full or blocked: held for as long as the app stays open.
      kept = false
    }
    tell()
  }
  globalThis.addEventListener?.('storage', (e) => {
    if (e.key !== KEY) return
    refresh()
    tell()
  })
  return {
    getState: () => state,
    hold(id, draft) {
      refresh()
      const { businessDate, scope } = draft
      const lines = latestLines([...(state[id]?.lines ?? []), ...draft.lines])
      set(id, { businessDate, scope, lines })
    },
    follow(id, lines) {
      refresh()
      const held = state[id]
      if (!held) return
      const known = new Map(held.lines.map((l) => [l.itemCode, l.countedAtMs]))
      const later = lines.filter((l) => l.countedAtMs > (known.get(l.itemCode) ?? Infinity))
      if (later.length > 0) set(id, { ...held, lines: latestLines([...held.lines, ...later]) })
    },
    discard(id) {
      refresh()
      if (state[id]) set(id, null)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

function deviceStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

let deviceStore: HeldCountStore | null = null

/** The app-wide store, created on first use. */
export function getHeldCounts(): HeldCountStore {
  deviceStore ??= createHeldCounts(deviceStorage())
  return deviceStore
}
