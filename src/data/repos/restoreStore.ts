import { arrayUnion, doc, getDocFromServer, runTransaction } from '../firestore'
import { getFirebase, waitForWrites } from '../firebase'
import { toDataError } from '../listener'
import { stillMissing, type ExistingSettings, type RestoreStore } from '../restoreWriter'
import { commitOps, serverIds } from './importStore'
import { serverInvoicePages } from './invoicePages'
import { serverSignedPages } from './signedPages'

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

/** Rules deployed before these existed refuse to read them: the rest is still restored. */
async function idsIfTaken(
  name: 'photos' | 'orders' | 'pastOrders' | 'kits' | 'settlements' | 'parityWeeks',
): Promise<ReadonlySet<string> | null> {
  try {
    return await serverIds(name)
  } catch (err) {
    if (toDataError(err).kind === 'denied') return null
    throw err
  }
}

/** As above, for the pages of photographed papers. */
async function pagesIfTaken<P>(read: () => Promise<readonly P[]>): Promise<readonly P[] | null> {
  try {
    return await read()
  } catch (err) {
    if (toDataError(err).kind === 'denied') return null
    throw err
  }
}

/**
 * Thin Firestore adapter for the restore. Every read is from the server: a stale cache could
 * hide an existing document, and a repeated create fails its whole batch.
 */
export function createRestoreStore(): RestoreStore {
  return {
    async existing() {
      // What a run that was cut off left on the device goes first: it must be there to be skipped.
      await waitForWrites()
      const [
        itemCodes,
        entryIds,
        draftIds,
        settings,
        photos,
        orders,
        pastOrders,
        kits,
        settlements,
        parityWeeks,
      ] = await Promise.all([
        serverIds('items'),
        serverIds('entries'),
        serverIds('drafts'),
        serverSettings(),
        idsIfTaken('photos'),
        idsIfTaken('orders'),
        idsIfTaken('pastOrders'),
        idsIfTaken('kits'),
        idsIfTaken('settlements'),
        idsIfTaken('parityWeeks'),
      ])
      return {
        itemCodes,
        entryIds,
        draftIds,
        settings,
        photoCodes: photos,
        orderCodes: orders,
        pastOrderIds: pastOrders,
        kitIds: kits,
        settlementIds: settlements,
        parityWeekIds: parityWeeks,
      }
    },
    commit: commitOps,
    invoicePages: () => pagesIfTaken(serverInvoicePages),
    signedPages: () => pagesIfTaken(serverSignedPages),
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
