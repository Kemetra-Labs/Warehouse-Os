import type { RestoreStore } from '../restoreWriter'
import { commitOps, serverIds } from './importStore'

/**
 * Thin Firestore adapter for the restore. Every read is from the server: a stale cache could
 * hide an existing document, and a repeated create fails its whole batch.
 */
export function createRestoreStore(): RestoreStore {
  return {
    async existing() {
      const [itemCodes, entryIds, draftIds] = await Promise.all([
        serverIds('items'),
        serverIds('entries'),
        serverIds('drafts'),
      ])
      return { itemCodes, entryIds, draftIds }
    },
    commit: commitOps,
  }
}
