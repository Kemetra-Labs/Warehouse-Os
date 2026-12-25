import { useMemo } from 'react'
import { useOnline } from '../app/useOnline'
import { useData } from '../data/DataProvider'
import { useLive } from '../data/live'
import { useInvoicePages } from '../data/InvoicePagesProvider'
import { useKits } from '../data/KitsProvider'
import { useOrders } from '../data/OrdersProvider'
import { isOpenEntry } from '../data/outbox'
import { useParityWeeks } from '../data/ParityWeeksProvider'
import { usePastOrders } from '../data/PastOrdersProvider'
import { usePhotos } from '../data/PhotosProvider'
import { useSignedPages } from '../data/SignedPagesProvider'
import { useSettlements } from '../data/SettlementsProvider'
import { useOutboxEntries } from '../data/useOutboxEntries'
import type { BackupData } from '../excel/backup'

export interface BackupSource {
  readonly data: BackupData
  /** The server itself has answered for everything in it, and is being heard now. */
  readonly confirmed: boolean
  /**
   * And no document still waits on this device (one could be refused), or could not be read. A file
   * made before that must not quiet the reminder.
   */
  readonly complete: boolean
  /** Documents of the store that the app cannot read. They are not in the file. */
  readonly unreadable: number
}

/** All that a backup holds, as this device knows it now. */
export function useBackupData(): BackupSource {
  const store = useData()
  const { items, movements, receipts, issueBatches, counts, stored, outbox } = store
  const { photos, ...photosAre } = usePhotos()
  const { orders, ...ordersAre } = useOrders()
  const { past, ...pastAre } = usePastOrders()
  const { kits, ...kitsAre } = useKits()
  const { settlements, ...settlementsAre } = useSettlements()
  const { parityWeeks, ...weeksAre } = useParityWeeks()
  const { pages, ...pagesAre } = useInvoicePages()
  const { pages: signed, ...signedAre } = useSignedPages()
  const { entries: unsent, loaded: outboxRead } = useOutboxEntries(outbox)
  const online = useOnline()
  const live = useLive()

  // Rules older than a collection refuse it: there is nothing of it to wait for.
  const known = [
    photosAre,
    ordersAre,
    pastAre,
    kitsAre,
    settlementsAre,
    weeksAre,
    pagesAre,
    signedAre,
  ].every((side) => side.confirmed || side.denied)
  const confirmed = store.serverConfirmed && known && online && live && !store.stale
  const unreadable = store.invalidDocs.length
  const data = useMemo<BackupData>(
    () => ({
      items,
      movements,
      receipts,
      issueBatches,
      counts,
      stored: {
        ...stored,
        photos: [...photos.values()],
        orders,
        pastOrders: past,
        kits,
        settlements,
        parityWeeks,
        invoicePages: pages,
        signedPages: signed,
      },
    }),
    [
      items,
      movements,
      receipts,
      issueBatches,
      counts,
      stored,
      photos,
      orders,
      past,
      kits,
      settlements,
      parityWeeks,
      pages,
      signed,
    ],
  )
  const settled = outboxRead && !unsent.some(isOpenEntry) && unreadable === 0
  return { data, confirmed, complete: confirmed && settled, unreadable }
}
