import { latestLines, type CountDraft } from '../domain/count'
import { countLineSchema, type CountLine } from '../domain/types'
import { z } from 'zod'

/**
 * What was counted on this device and the server has not accepted yet. The database keeps such
 * writes itself, but drops them when the server refuses them (the count was posted or deleted on
 * the other device meanwhile): an hour of counting must not go with them.
 */
const KEY = 'warehouse.heldCounts.v1'

const heldSchema = z.record(
  z.string(),
  z.object({ businessDate: z.string(), scope: z.string(), lines: z.array(countLineSchema) }),
)

export type HeldCounts = Readonly<Record<string, CountDraft>>

export interface HeldCountStore {
  getState(): HeldCounts
  /** Keeps the lines of `draft`, over older ones of the same items. */
  hold(id: string, draft: CountDraft): void
  /** The server has these lines. A line counted again since stays held. */
  release(id: string, lines: readonly CountLine[]): void
  discard(id: string): void
  subscribe(listener: () => void): () => void
}

function load(storage: Storage | null): HeldCounts {
  try {
    const parsed = heldSchema.safeParse(JSON.parse(storage?.getItem(KEY) ?? '{}'))
    return parsed.success ? parsed.data : {}
  } catch {
    return {}
  }
}

export function createHeldCounts(storage: Storage | null): HeldCountStore {
  let state = load(storage)
  const listeners = new Set<() => void>()
  const set = (id: string, draft: CountDraft | null): void => {
    const { [id]: _old, ...rest } = state
    state = draft && draft.lines.length > 0 ? { ...rest, [id]: draft } : rest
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
      set(id, { businessDate, scope, lines })
    },
    release(id, lines) {
      const held = state[id]
      if (!held) return
      const saved = new Map(lines.map((l) => [l.itemCode, l.countedAtMs]))
      const left = held.lines.filter((l) => l.countedAtMs > (saved.get(l.itemCode) ?? -1))
      if (left.length !== held.lines.length) set(id, { ...held, lines: left })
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
