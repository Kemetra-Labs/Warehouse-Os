import { z } from 'zod'
import {
  afterSend,
  decide,
  isUnsent,
  mergeHeld,
  withoutEnded,
  type Decision,
  type HeldChange,
  type HeldEdit,
  type HeldEdits,
} from '../domain/itemEdits'
import type { StoredItem } from '../domain/items'
import { itemSchema, type Item } from '../domain/types'
import { syncStore, type SyncStore } from './sync'

/**
 * Item edits wait here, not in the database's own queue: that queue writes over whatever the
 * server holds by then. Each is sent in a transaction that compares first (see `decide`).
 */
const KEY = 'warehouse.itemEdits.v1'

const fieldValue = z.union([z.string(), z.number(), z.boolean(), z.null()])
const heldSchema = z.record(
  z.string(),
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('change'),
      at: z.number(),
      fields: z.record(
        z.string(),
        z.object({ from: z.array(fieldValue), to: fieldValue, clash: z.boolean() }),
      ),
      addGtins: z.array(z.string()),
      removeGtins: z.array(z.string()),
    }),
    z.object({
      kind: z.literal('new'),
      at: z.number(),
      item: itemSchema.omit({ updatedAt: true }),
      taken: z.boolean(),
    }),
  ]),
)

export interface ItemEditStore {
  getState(): HeldEdits
  /** Changes what is held of one item; null holds nothing of it any more. */
  update(code: string, change: (held: HeldEdit | null) => HeldEdit | null): void
  updateAll(change: (held: HeldEdits) => HeldEdits): void
  subscribe(listener: () => void): () => void
}

function load(storage: Storage | null): HeldEdits {
  try {
    const parsed = heldSchema.safeParse(JSON.parse(storage?.getItem(KEY) ?? '{}'))
    return parsed.success ? (parsed.data as HeldEdits) : {}
  } catch {
    return {}
  }
}

export function createItemEditStore(storage: Storage | null): ItemEditStore {
  let state = load(storage)
  /** False once a write failed: from then on the memory is all there is. */
  let kept = storage !== null
  const listeners = new Set<() => void>()
  const tell = (): void => [...listeners].forEach((l) => l())
  const updateAll = (change: (held: HeldEdits) => HeldEdits): void => {
    // Another tab may have written since: its edits are not to be overwritten.
    const before = kept ? load(storage) : state
    const next = change(before)
    if (next === before) return
    state = next
    try {
      if (Object.keys(state).length === 0) storage?.removeItem(KEY)
      else storage?.setItem(KEY, JSON.stringify(state))
    } catch {
      // Storage full or blocked: held for as long as the app stays open.
      kept = false
    }
    tell()
  }
  globalThis.addEventListener?.('storage', (e) => {
    if ((e.key !== KEY && e.key !== null) || !kept) return
    state = load(storage)
    tell()
  })
  return {
    getState: () => state,
    updateAll,
    update(code, change) {
      updateAll((all) => {
        const { [code]: held = null, ...rest } = all
        const next = change(held)
        if (next === held) return all
        return next ? { ...rest, [code]: next } : rest
      })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export type Decide = (code: string, server: StoredItem | null) => Decision

export interface SenderDeps {
  readonly store: ItemEditStore
  /** Resolves once the database's own queue is empty: what waits there was written earlier. */
  readonly earlierWrites: () => Promise<void>
  /**
   * One transaction: reads the items from the server, and writes what `decide` says of each.
   * Throws `RefusedError` when the server refuses the write; anything else is tried again.
   */
  readonly transact: (codes: readonly string[], decide: Decide) => Promise<void>
  /** Resolves once the screens have what was written, so that nothing flips back and forth. */
  readonly shown: (written: ReadonlyMap<string, Partial<StoredItem>>) => Promise<void>
  readonly online?: () => boolean
  readonly sync?: SyncStore
}

/** The server read the write and said no: sending it again changes nothing. */
export class RefusedError extends Error {}

const CHUNK = 50
const RETRY_MS = [2_000, 5_000, 15_000, 30_000] as const

export interface ItemEditSender {
  /** Holds an edit and sends it. Settles with the server's answer; rejects when it is refused. */
  hold(edits: ReadonlyMap<string, HeldChange | StoredItem>): Promise<void>
  /** Sends what waits. Safe to call at any time. */
  flush(): void
  /** Sends what an earlier session left, and keeps trying while something waits. */
  start(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): () => void
}

interface Waiter {
  readonly codes: Set<string>
  readonly resolve: () => void
  readonly reject: (err: Error) => void
}

export function createItemEditSender(deps: SenderDeps): ItemEditSender {
  const { store, earlierWrites, transact, shown } = deps
  const online = deps.online ?? (() => navigator.onLine)
  const sync = deps.sync ?? syncStore
  const waiters = new Set<Waiter>()
  let running = false
  let again = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  const unsent = (): string[] =>
    Object.entries(store.getState()).flatMap(([code, h]) => (isUnsent(h) ? [code] : []))

  const answered = (codes: readonly string[], refused: boolean): void => {
    for (const w of [...waiters]) {
      const mine = codes.filter((c) => w.codes.delete(c))
      if (mine.length === 0) continue
      if (refused) w.reject(new RefusedError())
      else if (w.codes.size === 0) w.resolve()
      else continue
      waiters.delete(w)
    }
  }

  const drop = (codes: readonly string[]): void => {
    for (const code of codes) store.update(code, () => null)
    sync.reportRejected()
    answered(codes, true)
  }

  const send = async (codes: readonly string[]): Promise<void> => {
    const held = store.getState()
    const sent = new Map(codes.flatMap((c) => (held[c] ? [[c, held[c]] as const] : [])))
    const decisions = new Map<string, Decision>()
    try {
      await transact([...sent.keys()], (code, server) => {
        // A transaction that is tried again decides again: the last answer is the one that counts.
        const decision = decide(sent.get(code) as HeldEdit, server)
        decisions.set(code, decision)
        return decision
      })
    } catch (err) {
      if (!(err instanceof RefusedError)) throw err
      if (codes.length === 1) return drop(codes)
      // One bad edit must not hold back or undo the others.
      for (const code of codes) await send([code])
      return
    }
    await shown(new Map([...decisions].flatMap(([c, d]) => (d.write ? [[c, d.write]] : []))))
    const gone = [...decisions].flatMap(([code, d]) => (d.gone ? [code] : []))
    for (const [code, d] of decisions) {
      if (d.gone) continue
      store.update(code, (now) => afterSend(now, sent.get(code) as HeldEdit, d.left))
    }
    if (gone.length > 0) drop(gone)
    answered(
      codes.filter((c) => !gone.includes(c)),
      false,
    )
  }

  const pass = async (): Promise<void> => {
    if (running) {
      again = true
      return
    }
    if (timer !== null) clearTimeout(timer)
    timer = null
    if (!online() || unsent().length === 0) return
    running = true
    try {
      do {
        again = false
        await earlierWrites()
        const codes = unsent()
        for (let i = 0; i < codes.length; i += CHUNK) await send(codes.slice(i, i + CHUNK))
      } while (again || unsent().length > 0)
      failures = 0
    } catch {
      const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]
      failures += 1
      timer = setTimeout(() => void pass(), wait)
    } finally {
      running = false
    }
  }

  return {
    hold(edits) {
      const answer = new Promise<void>((resolve, reject) => {
        waiters.add({ codes: new Set(edits.keys()), resolve, reject })
      })
      store.updateAll((all) => {
        const next = { ...all }
        for (const [code, edit] of edits) {
          const held: HeldEdit | null =
            'kind' in edit
              ? mergeHeld(all[code] ?? null, edit)
              : { kind: 'new', at: Date.now(), item: edit, taken: false }
          if (held) next[code] = held
        }
        return next
      })
      // An edit that changed nothing has nothing to wait for.
      answered(
        [...edits.keys()].filter((c) => !store.getState()[c]),
        false,
      )
      void pass()
      return answer
    },
    flush: () => void pass(),
    start(target) {
      const onOnline = (): void => {
        failures = 0
        void pass()
      }
      target.addEventListener('online', onOnline)
      void pass()
      return () => {
        target.removeEventListener('online', onOnline)
        if (timer !== null) clearTimeout(timer)
        timer = null
      }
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

let deviceStore: ItemEditStore | null = null

/** The app-wide store, created on first use. */
export function getItemEdits(): ItemEditStore {
  deviceStore ??= createItemEditStore(deviceStorage())
  return deviceStore
}

/** Ends the clashes that the server's own items settled. */
export const endClashes = (items: readonly Item[], store = getItemEdits()): void =>
  store.updateAll((held) => withoutEnded(held, items))
