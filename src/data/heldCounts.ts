import { latestLines, type CountDraft } from '../domain/count'
import { countLineSchema, type CountLine } from '../domain/types'
import { z } from 'zod'

/**
 * What was counted on this device, until the count is posted with it. The database drops a write
 * that the server refuses (the count was posted or deleted on the other device meanwhile), and a
 * device that was offline can post the count without lines that the server already had: an hour of
 * counting must not go with either.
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
    saved: z.record(z.string(), z.number()),
  }),
)

export interface HeldCount extends CountDraft {
  /** `countedAtMs` of the lines that the server took into the open count, by item. */
  readonly saved: Readonly<Record<string, number>>
}
export type HeldCounts = Readonly<Record<string, HeldCount>>

export interface HeldCountStore {
  getState(): HeldCounts
  /** Keeps the lines of `draft`, over older ones of the same items. */
  hold(id: string, draft: CountDraft): void
  /** The server took these lines into the open count. */
  markSaved(id: string, lines: readonly CountLine[]): void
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
  const listeners = new Set<() => void>()
  const set = (id: string, held: HeldCount | null): void => {
    const { [id]: _old, ...rest } = state
    state = held ? { ...rest, [id]: held } : rest
    try {
      storage?.setItem(KEY, JSON.stringify(state))
    } catch {
      // Storage full or blocked: held for as long as the app stays open.
    }
    for (const l of [...listeners]) l()
  }
  return {
    getState: () => state,
    hold(id, draft) {
      const { businessDate, scope } = draft
      const lines = latestLines([...(state[id]?.lines ?? []), ...draft.lines])
      set(id, { businessDate, scope, lines, saved: state[id]?.saved ?? {} })
    },
    markSaved(id, lines) {
      const held = state[id]
      if (!held) return
      const saved = Object.fromEntries(lines.map((l) => [l.itemCode, l.countedAtMs]))
      set(id, { ...held, saved: { ...held.saved, ...saved } })
    },
    discard(id) {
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
