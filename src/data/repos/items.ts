import {
  arrayUnion,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore'
import { postedAtOf } from '../../domain/entry'
import { changeOf } from '../../domain/itemEdits'
import type { StoredItem } from '../../domain/items'
import { itemSchema, type Entry, type Item } from '../../domain/types'
import { stripUndefined, toMillis } from '../convert'
import { getFirebase, waitForWrites } from '../firebase'
import { createItemEditSender, getItemEdits, RefusedError, type Decide } from '../itemEdits'
import type { Listener, Unsubscribe } from '../listener'
import { listenCollection, type InvalidDoc } from './shared'
import { watchWrite } from '../sync'

export function subscribeItems(
  listener: Listener<Item>,
  onInvalid: (bad: readonly InvalidDoc[]) => void,
): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'items'),
    itemSchema,
    {
      onData: (rows, meta) => {
        latest = rows.map((r) => r.value)
        listener.onData(latest, meta)
        for (const look of [...watchers]) look(latest)
      },
      onError: listener.onError,
    },
    onInvalid,
  )
}

type Written = ReadonlyMap<string, Partial<StoredItem>>
/** The items as of the latest snapshot. */
let latest: readonly Item[] = []
/** Told of every snapshot of the items. */
const watchers = new Set<(rows: readonly Item[]) => void>()
const SHOWN_WITHIN_MS = 3_000

const holds = (item: Item | undefined, written: Partial<StoredItem>): boolean =>
  item !== undefined &&
  Object.entries(written).every(
    ([k, v]) => JSON.stringify(item[k as keyof StoredItem] ?? null) === JSON.stringify(v ?? null),
  )

/** Waits for a snapshot that holds what was written; not for long, another edit may be over it. */
function shown(written: Written): Promise<void> {
  if (written.size === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      watchers.delete(look)
      resolve()
    }
    const look = (rows: readonly Item[]): void => {
      const byCode = new Map(rows.map((r) => [r.code, r]))
      if ([...written].every(([code, w]) => holds(byCode.get(code), w))) done()
    }
    const timer = setTimeout(done, SHOWN_WITHIN_MS)
    watchers.add(look)
    look(latest)
  })
}

/** An edit sent this soon was not made offline: the server's clock is the better one. */
const AT_ONCE_MS = 10_000

const REFUSALS: ReadonlySet<unknown> = new Set(['permission-denied', 'invalid-argument'])

/**
 * Compares and writes in one transaction. A read that fails says nothing about the edit (no
 * network, or not the owner's account), so only a refused write is a `RefusedError`.
 */
async function transact(codes: readonly string[], decide: Decide): Promise<void> {
  const { db } = getFirebase()
  let reading = true
  try {
    await runTransaction(db, async (tx) => {
      reading = true
      const refs = codes.map((code) => doc(db, 'items', code))
      const snaps = await Promise.all(refs.map((ref) => tx.get(ref)))
      const decisions = codes.map((code, i) => {
        const snap = snaps[i]
        return decide(code, snap?.exists() ? readItem(snap.data()) : null)
      })
      // A price typed offline counts from when it was typed, so that a receipt posted after it
      // still has the last word, but it stays after the receipt it was typed over.
      const stamps = await Promise.all(
        decisions.map(async ({ priced }) => {
          if (priced === null) return {}
          if (Date.now() - priced.at < AT_ONCE_MS) return { priceSetAt: serverTimestamp() }
          const under = priced.over === null ? null : await tx.get(doc(db, 'entries', priced.over))
          const entry = under?.exists() ? (under.data() as Pick<Entry, 'postedAt'>) : null
          const after = entry ? toMillis(postedAtOf({ originalPostedAt: null, ...entry })) + 1 : 0
          return { priceSetAt: new Date(Math.max(priced.at, after)) }
        }),
      )
      reading = false
      refs.forEach((ref, i) => {
        const { write = null, create = false } = decisions[i] ?? {}
        if (write === null) return
        const stamp = stamps[i]
        const data = stripUndefined({ ...write, ...stamp, updatedAt: serverTimestamp() })
        if (create) tx.set(ref, data)
        else tx.update(ref, data)
      })
    })
  } catch (err) {
    if (!reading && REFUSALS.has((err as { readonly code?: unknown }).code)) {
      throw new RefusedError()
    }
    throw err
  }
}

/** Absent optional fields read as the app shows them. What cannot be parsed is compared as it is. */
function readItem(data: DocumentData): StoredItem {
  const parsed = itemSchema.safeParse(data)
  return parsed.success
    ? parsed.data
    : ({ gtins: [], nameAr: '', ...data } as unknown as StoredItem)
}

/** Every item edit of this device goes through here (see `src/domain/itemEdits.ts`). */
export const itemEditSender = createItemEditSender({
  store: getItemEdits(),
  earlierWrites: () => waitForWrites(),
  transact,
  shown,
})

/** Creates a new item. A code that another device used meanwhile is told, never overwritten. */
export function saveItem(item: StoredItem): Promise<void> {
  return itemEditSender.hold(new Map([[item.code, item]]))
}

/**
 * Edits an existing item with only the changed fields (see `itemEditPatch`). `base` is the stored
 * item as the form opened on it: a field that another device changed since is asked about. A
 * price set by hand is stamped: it is in use until a later purchase (see `pricesInUse`). `over` is
 * the receipt whose price was in use when it was typed.
 */
export function updateItem(
  base: Item,
  patch: Partial<StoredItem>,
  over: string | null = null,
): Promise<void> {
  return itemEditSender.hold(new Map([[base.code, changeOf(base, patch, Date.now(), over)]]))
}

export interface ItemEdit {
  /** The stored item, as this device showed it. */
  readonly base: Item
  readonly patch: Partial<StoredItem>
  /** As in `updateItem`. */
  readonly over?: string | null
}

/** Edits many items at once, each as `updateItem` does. */
export function updateItems(edits: readonly ItemEdit[]): Promise<void> {
  if (edits.length === 0) return Promise.resolve()
  const at = Date.now()
  return itemEditSender.hold(
    new Map(edits.map((e) => [e.base.code, changeOf(e.base, e.patch, at, e.over ?? null)])),
  )
}

/** Writes one field of many items, nothing else about them. */
function setOnItems(
  items: readonly Item[],
  field: Partial<Pick<Item, 'category' | 'location'>>,
): Promise<void> {
  const at = Date.now()
  return itemEditSender.hold(new Map(items.map((i) => [i.code, changeOf(i, field, at)])))
}

export const setCategory = (items: readonly Item[], category: string): Promise<void> =>
  setOnItems(items, { category })

/** An empty place takes the items off the one they had. */
export const setLocation = (items: readonly Item[], location: string): Promise<void> =>
  setOnItems(items, { location })

/**
 * Barcodes a receipt taught. An item that is itself still waiting on this device takes them
 * along; the server does not know it yet and would refuse them.
 */
export function linkGtins(code: string, gtins: readonly string[]): Promise<void> {
  const held = getItemEdits().getState()[code]
  if (held?.kind === 'new') {
    const all = [...new Set([...held.item.gtins, ...gtins])]
    return updateItem({ ...held.item, updatedAt: new Date() }, { gtins: all })
  }
  const { db } = getFirebase()
  return watchWrite(
    updateDoc(doc(db, 'items', code), {
      gtins: arrayUnion(...gtins),
      updatedAt: serverTimestamp(),
    }),
  )
}

/** Firestore allows 500 writes per batch; the import writer stays under it the same way. */
const AUTHORITY_BATCH_SIZE = 450

/**
 * Sets the authority code (and `updatedAt`) on existing items, nothing else. Rules allow exactly
 * this write (`authorityCode` is on the items allowlist). The commits run side by side and the
 * promise settles when all of them are acknowledged; offline they queue on the device.
 */
export function setAuthorityCodes(
  all: readonly { readonly itemCode: string; readonly authorityCode: string }[],
): Promise<void> {
  const { db } = getFirebase()
  // An item still waiting on this device is not on the server yet, and would fail its whole batch.
  const held = getItemEdits().getState()
  const commits = all.flatMap(({ itemCode, authorityCode }) => {
    const h = held[itemCode]
    if (h?.kind !== 'new') return []
    return [updateItem({ ...h.item, updatedAt: new Date() }, { authorityCode })]
  })
  const updates = all.filter((u) => held[u.itemCode]?.kind !== 'new')
  for (let i = 0; i < updates.length; i += AUTHORITY_BATCH_SIZE) {
    const batch = writeBatch(db)
    for (const u of updates.slice(i, i + AUTHORITY_BATCH_SIZE)) {
      batch.update(doc(db, 'items', u.itemCode), {
        authorityCode: u.authorityCode,
        updatedAt: serverTimestamp(),
      })
    }
    commits.push(watchWrite(batch.commit()))
  }
  return Promise.all(commits).then(() => undefined)
}
