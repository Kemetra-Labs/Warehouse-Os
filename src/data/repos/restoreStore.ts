import { arrayUnion, doc, getDocFromServer, runTransaction } from 'firebase/firestore'
import { getFirebase } from '../firebase'
import { stillMissing, type ExistingSettings, type RestoreStore } from '../restoreWriter'
import { commitOps, serverIds } from './importStore'

const filledFields = (data: Record<string, unknown>): ReadonlySet<string> =>
  new Set(Object.keys(data).filter((k) => data[k] !== null))

async function serverSettings(): Promise<ExistingSettings> {
  const snap = await getDocFromServer(doc(getFirebase().db, 'settings', 'app'))
  const data = snap.data() ?? {}
  const ids: unknown = data.lastLedgerExportedIds
  return {
    fields: filledFields(data),
    exportedIds: new Set(Array.isArray(ids) ? ids.map(String) : []),
  }
}

/**
 * Thin Firestore adapter for the restore. Every read is from the server: a stale cache could
 * hide an existing document, and a repeated create fails its whole batch.
 */
export function createRestoreStore(): RestoreStore {
  return {
    async existing() {
      const [itemCodes, entryIds, draftIds, settings] = await Promise.all([
        serverIds('items'),
        serverIds('entries'),
        serverIds('drafts'),
        serverSettings(),
      ])
      return { itemCodes, entryIds, draftIds, settings }
    },
    commit: commitOps,
    /** A transaction: a setting another device saved since the plan is kept, not overwritten. */
    async mergeSettings(patch) {
      const { db } = getFirebase()
      const ref = doc(db, 'settings', 'app')
      await runTransaction(db, async (tx) => {
        const current = (await tx.get(ref)).data() ?? {}
        const { addExportedIds, ...fields } = stillMissing(patch, filledFields(current))
        const ids =
          addExportedIds.length > 0 ? { lastLedgerExportedIds: arrayUnion(...addExportedIds) } : {}
        const data = { ...fields, ...ids }
        if (Object.keys(data).length > 0) tx.set(ref, data, { merge: true })
      })
    },
  }
}
