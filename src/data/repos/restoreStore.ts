import { arrayUnion, doc, getDocFromServer, setDoc } from 'firebase/firestore'
import { getFirebase } from '../firebase'
import type { ExistingSettings, RestoreStore } from '../restoreWriter'
import { commitOps, serverIds } from './importStore'

async function serverSettings(): Promise<ExistingSettings> {
  const snap = await getDocFromServer(doc(getFirebase().db, 'settings', 'app'))
  const data = snap.data() ?? {}
  const ids: unknown = data.lastLedgerExportedIds
  return {
    fields: new Set(Object.keys(data).filter((k) => data[k] !== null)),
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
    async mergeSettings({ addExportedIds, ...fields }) {
      const ids =
        addExportedIds.length > 0 ? { lastLedgerExportedIds: arrayUnion(...addExportedIds) } : {}
      await setDoc(doc(getFirebase().db, 'settings', 'app'), { ...fields, ...ids }, { merge: true })
    },
  }
}
