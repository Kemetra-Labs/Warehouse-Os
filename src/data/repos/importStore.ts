import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { toMillis, stripUndefined } from '../convert'
import { getFirebase, waitForWrites } from '../firebase'
import type { ImportMark, ImportStore, PlannedOp } from '../importWriter'

/** Writes planned documents in one batch; the stamp field gets the server time. */
export async function commitOps(ops: readonly PlannedOp[]): Promise<void> {
  const { db } = getFirebase()
  const batch = writeBatch(db)
  for (const op of ops) {
    const stamp = op.stamp === null ? {} : { [op.stamp]: serverTimestamp() }
    batch.set(doc(db, op.collection, op.id), stripUndefined({ ...op.data, ...stamp }))
  }
  await batch.commit()
}

/** The ids of a collection as the server holds them, optionally only those with a prefix. */
export async function serverIds(name: string, prefix?: string): Promise<ReadonlySet<string>> {
  const { db } = getFirebase()
  const ref = collection(db, name)
  // A document-ID range: every id that starts with `prefix` ('.' sorts right after '-').
  const q =
    prefix === undefined
      ? ref
      : query(
          ref,
          where(documentId(), '>=', prefix),
          where(documentId(), '<', `${prefix.slice(0, -1)}.`),
        )
  const snap = await getDocsFromServer(q)
  return new Set(snap.docs.map((d) => d.id))
}

/**
 * Thin Firestore adapter for the import (no logic worth unit-testing; the planner and the
 * runner in importWriter.ts are tested with a fake store). Everything reads from the server:
 * a stale cache could hide an existing entry, and re-sending it would fail its whole batch
 * because entries are create-only.
 */
export function createImportStore(): ImportStore {
  const { db } = getFirebase()
  return {
    async readImportMark(): Promise<ImportMark | null> {
      // What a run that was cut off left on the device goes first: it must be there to be skipped.
      await waitForWrites()
      const snap = await getDocFromServer(doc(db, 'settings', 'app'))
      const mark = snap.exists()
        ? (snap.data() as { workbookImport?: unknown }).workbookImport
        : null
      if (typeof mark !== 'object' || mark === null) return null
      return { importedAtMs: toMillis((mark as { importedAt?: unknown }).importedAt) }
    },
    existingItemCodes: () => serverIds('items'),
    existingEntryIds: () => serverIds('entries', 'import-'),
    commit: commitOps,
    async markImported(mark): Promise<void> {
      const workbookImport = { ...mark, importedAt: serverTimestamp() }
      await setDoc(doc(db, 'settings', 'app'), { workbookImport }, { merge: true })
    },
  }
}
