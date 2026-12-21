import { onSnapshot, type DocumentData, type Query, type QuerySnapshot } from 'firebase/firestore'
import { parseDocs } from '../convert'
import { toDataError, type Listener, type Unsubscribe } from '../listener'
import type { z } from 'zod'

/** A stored document the app could not read. It is never dropped silently: it is reported. */
export interface InvalidDoc {
  readonly collection: string
  readonly id: string
  readonly message: string
}

/**
 * Live listener over a collection: parsed with zod, metadata changes included. Every snapshot
 * reports the documents that failed to parse (an empty list when all are fine), so a document
 * that becomes readable again stops being reported.
 */
export function listenCollection<T>(
  query: Query<DocumentData>,
  schema: z.ZodType<T>,
  listener: Listener<{ id: string; value: T }>,
  onInvalid: (bad: readonly InvalidDoc[]) => void,
): Unsubscribe {
  const name = 'path' in query ? String((query as { path: unknown }).path) : 'unknown'
  return onSnapshot(
    query,
    { includeMetadataChanges: true },
    (snap: QuerySnapshot<DocumentData>) => {
      // 'estimate' keeps a pending serverTimestamp() usable as a Timestamp locally.
      const raw = snap.docs.map((d) => ({
        id: d.id,
        data: d.data({ serverTimestamps: 'estimate' }),
      }))
      const { ok, errors } = parseDocs(schema, raw)
      onInvalid(errors.map((e) => ({ collection: name, id: e.id, message: e.message })))
      const pendingCount = snap.docs.filter((d) => d.metadata.hasPendingWrites).length
      listener.onData(ok, { pendingCount, fromCache: snap.metadata.fromCache })
    },
    (err) => listener.onError(toDataError(err)),
  )
}
