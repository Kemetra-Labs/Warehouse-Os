import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { cancelEntryId } from '../../domain/cancel'
import { project, type Projection, type StoredDraft, type StoredEntry } from '../../domain/entry'
import { draftSchema, entrySchema, type DraftDoc } from '../../domain/types'
import { stripUndefined } from '../convert'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import type { Outbox } from '../outbox'
import { EntryConflictError, type EntryPayload, type PostDeps } from '../post'
import { watchWrite } from '../sync'
import { listenCollection, type InvalidDoc } from './shared'

export function subscribeEntries(
  listener: Listener<StoredEntry>,
  onInvalid: (bad: readonly InvalidDoc[]) => void,
): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'entries'),
    entrySchema,
    {
      onData: (rows, meta) =>
        listener.onData(
          rows.map((r) => ({ ...r.value, id: r.id })),
          meta,
        ),
      onError: listener.onError,
    },
    onInvalid,
  )
}

export function subscribeDrafts(
  listener: Listener<StoredDraft>,
  onInvalid: (bad: readonly InvalidDoc[]) => void,
): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'drafts'),
    draftSchema,
    {
      onData: (rows, meta) =>
        listener.onData(
          rows.map((r) => ({ ...r.value, id: r.id })),
          meta,
        ),
      onError: listener.onError,
    },
    onInvalid,
  )
}

/** Writes (or overwrites) a draft. Rules refuse it once an entry with its id exists. */
export function saveDraftDoc(id: string, draft: DraftDoc): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(setDoc(doc(db, 'drafts', id), stripUndefined(draft)))
}

/**
 * One atomic write: the entry is created (create-only: a second send is refused, never applied
 * twice) and its draft, if any, deleted. GTIN links go beside it: `arrayUnion` is idempotent.
 */
export function commitEntry(payload: EntryPayload): Promise<void> {
  const { db } = getFirebase()
  const batch = writeBatch(db)
  const data = stripUndefined({ ...payload.entry, postedAt: serverTimestamp() })
  batch.set(doc(db, 'entries', payload.id), data)
  if (payload.entry.kind === 'receipt' || payload.entry.kind === 'issue') {
    batch.delete(doc(db, 'drafts', payload.id))
  }
  for (const link of payload.gtinLinks) {
    if (link.addGtins.length === 0) continue
    void watchWrite(
      updateDoc(doc(db, 'items', link.code), {
        gtins: arrayUnion(...link.addGtins),
        updatedAt: serverTimestamp(),
      }),
    ).catch(() => undefined)
  }
  return batch.commit()
}

const movementIds = (list: unknown): string[] =>
  Array.isArray(list)
    ? list.map((m) =>
        typeof m === 'object' && m !== null ? String((m as { id?: unknown }).id) : '',
      )
    : []

/**
 * Asks the server (never the cache) whether it holds the entry. Throws `EntryConflictError` when
 * it holds an entry under this id with other movements.
 */
export async function checkEntry(payload: EntryPayload): Promise<boolean> {
  const { db } = getFirebase()
  const snap = await getDocFromServer(doc(db, 'entries', payload.id))
  if (!snap.exists()) return false
  const held = movementIds(snap.get('movements'))
  const mine = payload.entry.movements.map((m) => m.id)
  if (held.length !== mine.length || held.some((id, i) => id !== mine[i])) {
    throw new EntryConflictError()
  }
  return true
}

/** The Firebase side of every post. */
export const entryDeps = (outbox: Pick<Outbox, 'put' | 'markAcked' | 'markFailed'>): PostDeps => ({
  outbox,
  commit: commitEntry,
  check: checkEntry,
})

/**
 * One document as the app shows it, read from the local cache (or the server when online): the
 * entry with its cancel, or else the draft. Empty when neither exists.
 */
export async function readDocument(id: string): Promise<Projection> {
  const { db } = getFirebase()
  const parseEntry = async (entryId: string): Promise<StoredEntry[]> => {
    const snap = await getDoc(doc(db, 'entries', entryId))
    if (!snap.exists()) return []
    const parsed = entrySchema.safeParse(snap.data({ serverTimestamps: 'estimate' }))
    return parsed.success ? [{ ...parsed.data, id: entryId }] : []
  }
  const entries = await parseEntry(id)
  if (entries.length > 0) {
    const cancel = await parseEntry(cancelEntryId(id))
    return project({ items: [], entries: [...entries, ...cancel], drafts: [] })
  }
  const snap = await getDoc(doc(db, 'drafts', id))
  const parsed = snap.exists() ? draftSchema.safeParse(snap.data()) : null
  const drafts: StoredDraft[] = parsed?.success ? [{ ...parsed.data, id }] : []
  return project({ items: [], entries: [], drafts })
}
