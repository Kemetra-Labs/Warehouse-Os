import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  FieldPath,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { cancelEntryId } from '../../domain/cancel'
import { project, type Projection, type StoredDraft, type StoredEntry } from '../../domain/entry'
import { draftSchema, entrySchema, type CountLine, type DraftDoc } from '../../domain/types'
import { stripUndefined } from '../convert'
import { sameEntry } from '../entryMatch'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import type { Outbox } from '../outbox'
import { EntryConflictError, type EntryPayload, type PostDeps } from '../post'
import { watchDelete, watchWrite } from '../sync'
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

/** Writes one part of a new draft; a part that another device wrote meanwhile stays. */
export function mergeDraftDoc(id: string, draft: DraftDoc): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(setDoc(doc(db, 'drafts', id), stripUndefined(draft), { merge: true }))
}

/**
 * Writes the counted lines of one device into an open count, and nothing else of it. Refused when
 * the draft is gone: what was deleted on the other device does not come back.
 */
export function updateCountLines(
  id: string,
  deviceId: string,
  lines: readonly CountLine[],
): Promise<void> {
  const [first, ...rest] = lines
  if (!first) return Promise.resolve()
  const { db } = getFirebase()
  const at = (l: CountLine): FieldPath => new FieldPath('lines', deviceId, l.itemCode)
  const more = rest.flatMap((l) => [at(l), l])
  return watchWrite(updateDoc(doc(db, 'drafts', id), at(first), first, ...more))
}

/** Removes a draft for good (nothing it holds was ever posted). */
export function deleteDraftDoc(id: string): Promise<void> {
  const { db } = getFirebase()
  return watchDelete(deleteDoc(doc(db, 'drafts', id)))
}

/** The kinds that are posted from a draft under the same id. */
const DRAFTED: ReadonlySet<string> = new Set(['receipt', 'issue', 'count'])

/**
 * One atomic write: the entry is created (create-only: a second send is refused, never applied
 * twice) and its draft, if any, deleted. GTIN links go beside it: `arrayUnion` is idempotent.
 */
export function commitEntry(payload: EntryPayload): Promise<void> {
  const { db } = getFirebase()
  const batch = writeBatch(db)
  const data = stripUndefined({ ...payload.entry, postedAt: serverTimestamp() })
  batch.set(doc(db, 'entries', payload.id), data)
  if (DRAFTED.has(payload.entry.kind)) {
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

/**
 * Asks the server (never the cache) whether it holds the entry. Throws `EntryConflictError` when
 * it holds an entry under this id with other content.
 */
export async function checkEntry(payload: EntryPayload): Promise<boolean> {
  const { db } = getFirebase()
  const snap = await getDocFromServer(doc(db, 'entries', payload.id))
  if (!snap.exists()) return false
  if (!sameEntry(snap.data(), payload.entry)) throw new EntryConflictError()
  return true
}

/** The Firebase side of every post. */
export const entryDeps = (
  outbox: Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>,
): PostDeps => ({
  outbox,
  commit: commitEntry,
  check: checkEntry,
})

/**
 * One document as the app shows it, read from the local cache (or the server when online): the
 * entry with its cancel, or else the draft. Empty when neither exists; throws when that cannot be
 * known offline.
 */
export async function readDocument(id: string): Promise<Projection> {
  const { db } = getFirebase()
  // Offline, Firestore refuses to say that a document it does not hold is missing. What is held
  // still opens: a draft whose entry was never written, a posted document that has no cancel.
  let refusal: unknown = null
  const read = async (path: 'entries' | 'drafts', docId: string) => {
    try {
      return await getDoc(doc(db, path, docId))
    } catch (err) {
      if ((err as { readonly code?: unknown }).code !== 'unavailable') throw err
      refusal = err
      return null
    }
  }
  const parseEntry = async (entryId: string): Promise<StoredEntry[]> => {
    const snap = await read('entries', entryId)
    if (!snap?.exists()) return []
    const parsed = entrySchema.safeParse(snap.data({ serverTimestamps: 'estimate' }))
    return parsed.success ? [{ ...parsed.data, id: entryId }] : []
  }
  const entries = await parseEntry(id)
  if (entries.length > 0) {
    const cancel = await parseEntry(cancelEntryId(id))
    return project({ items: [], entries: [...entries, ...cancel], drafts: [] })
  }
  const snap = await read('drafts', id)
  if (refusal !== null && !snap?.exists()) throw refusal
  const parsed = snap?.exists() ? draftSchema.safeParse(snap.data()) : null
  const drafts: StoredDraft[] = parsed?.success ? [{ ...parsed.data, id }] : []
  return project({ items: [], entries: [], drafts })
}
