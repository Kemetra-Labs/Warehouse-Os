import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  project,
  type CountRow,
  type IssueRow,
  type MovementRow,
  type ReceiptRow,
  type StoredDraft,
  type StoredEntry,
} from '../domain/entry'
import { isUnsent, withHeld } from '../domain/itemEdits'
import type { Item, Settings } from '../domain/types'
import { DEFAULT_SETTINGS } from './convert'
import { waitForWrites } from './firebase'
import { followServer, getItemEdits } from './itemEdits'
import type { DataError } from './listener'
import { liveStore } from './live'
import { createOutbox, type Outbox } from './outbox'
import { reattachPending } from './post'
import { startReconciling } from './reconcileAll'
import { entryDeps, subscribeDrafts, subscribeEntries } from './repos/entries'
import { itemEditSender, subscribeItems } from './repos/items'
import type { InvalidDoc } from './repos/shared'
import { subscribeSettings } from './repos/settings'
import { syncStore, watchEarlierWrites } from './sync'
import { useItemClashCount } from './useItemClashCount'

export type DataStatus = 'loading' | 'ready' | 'denied' | 'error'

export interface DataValue {
  readonly status: DataStatus
  readonly error: DataError | null
  /** True when a listener stopped after the data had loaded: what is shown no longer updates. */
  readonly stale: boolean
  /** True once the server itself (not only this device's cache) has answered for every collection. */
  readonly serverConfirmed: boolean
  /** Items with `priceMinor` as the price in use (derived from the ledger). */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly settings: Settings
  /** Receipts of every status: drafts, posted, cancelled. */
  readonly receipts: readonly ReceiptRow[]
  /** Issue batches of every status. */
  readonly issueBatches: readonly IssueRow[]
  /** Stock counts of every status. */
  readonly counts: readonly CountRow[]
  /** True once entries and drafts have answered at least once (numbering waits for it). */
  readonly issueBatchesLoaded: boolean
  /** Stored documents the app could not read. They are shown, never silently dropped. */
  readonly invalidDocs: readonly InvalidDoc[]
  /** What the database holds, exactly (the backup keeps this). */
  readonly stored: {
    readonly items: readonly Item[]
    readonly entries: readonly StoredEntry[]
    readonly drafts: readonly StoredDraft[]
    readonly settings: Settings
  }
  readonly outbox: Outbox
}

const DataContext = createContext<DataValue | null>(null)

export function useData(): DataValue {
  const value = useContext(DataContext)
  if (!value) throw new Error('useData must be used inside <DataProvider>')
  return value
}

interface Loaded {
  items: boolean
  entries: boolean
  drafts: boolean
  settings: boolean
}

const NONE_LOADED: Loaded = { items: false, entries: false, drafts: false, settings: false }

/**
 * Whether a snapshot is an answer. An empty one from the cache alone is not: the cache of a new
 * device is empty before the server is heard, and a store shown empty would look real.
 */
export const isAnswer = (rows: readonly unknown[], fromCache: boolean): boolean =>
  rows.length > 0 || !fromCache

type InvalidBy = Readonly<Record<string, readonly InvalidDoc[]>>

/**
 * One live listener per collection (items, entries, drafts, settings). Everything the screens
 * read is projected from them; the outbox feeds failures to the sync pill.
 */
export function DataProvider({ children }: { readonly children: ReactNode }) {
  const outbox = useMemo(() => createOutbox(), [])
  const [serverItems, setServerItems] = useState<readonly Item[]>([])
  const edits = getItemEdits()
  const held = useSyncExternalStore(edits.subscribe, edits.getState)
  const [entries, setEntries] = useState<readonly StoredEntry[]>([])
  const [drafts, setDrafts] = useState<readonly StoredDraft[]>([])
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState<Loaded>(NONE_LOADED)
  const [confirmed, setConfirmed] = useState<Loaded>(NONE_LOADED)
  const [error, setError] = useState<DataError | null>(null)
  const [invalidBy, setInvalidBy] = useState<InvalidBy>({})

  useEffect(() => {
    const mark = (key: keyof Loaded, fromCache: boolean): void => {
      setLoaded((l) => (l[key] ? l : { ...l, [key]: true }))
      if (!fromCache) setConfirmed((c) => (c[key] ? c : { ...c, [key]: true }))
    }
    const fail = (e: DataError): void => setError((prev) => (prev?.kind === 'denied' ? prev : e))
    const invalid =
      (key: string) =>
      (bad: readonly InvalidDoc[]): void =>
        setInvalidBy((prev) =>
          (prev[key]?.length ?? 0) === 0 && bad.length === 0 ? prev : { ...prev, [key]: bad },
        )
    const offs = [
      subscribeItems(
        {
          onData: (rows, meta) => {
            setServerItems(rows)
            if (!meta.fromCache) followServer(rows)
            syncStore.reportPending('items', meta.pendingCount)
            liveStore.report('items', !meta.fromCache)
            if (isAnswer(rows, meta.fromCache)) mark('items', meta.fromCache)
          },
          onError: fail,
        },
        invalid('items'),
      ),
      subscribeEntries(
        {
          onData: (rows, meta) => {
            setEntries(rows)
            syncStore.reportPending('entries', meta.pendingCount)
            liveStore.report('entries', !meta.fromCache)
            if (isAnswer(rows, meta.fromCache)) mark('entries', meta.fromCache)
          },
          onError: fail,
        },
        invalid('entries'),
      ),
      subscribeDrafts(
        {
          onData: (rows, meta) => {
            setDrafts(rows)
            syncStore.reportPending('drafts', meta.pendingCount)
            liveStore.report('drafts', !meta.fromCache)
            mark('drafts', meta.fromCache)
          },
          onError: fail,
        },
        invalid('drafts'),
      ),
      subscribeSettings({
        onData: (s, meta) => {
          setSettings(s)
          syncStore.reportPending('settings', meta.pendingCount)
          liveStore.report('settings', !meta.fromCache)
          mark('settings', meta.fromCache)
        },
        onError: fail,
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    // Documents waiting for the network live only on this device: ask the browser never to clear
    // them to save space. A refusal changes nothing.
    void navigator.storage?.persist?.().catch(() => undefined)
  }, [])

  useEffect(() => watchEarlierWrites(waitForWrites), [])

  const invalidDocs = useMemo(() => Object.values(invalidBy).flat(), [invalidBy])
  const toDecide = useItemClashCount()
  useEffect(() => syncStore.reportInvalid(invalidDocs.length + toDecide), [invalidDocs, toDecide])

  useEffect(() => itemEditSender.start(window), [])
  useEffect(() => {
    syncStore.reportPending('itemEdits', Object.values(held).filter(isUnsent).length)
  }, [held])

  useEffect(() => {
    // Entries that were waiting when the app closed: ask the server, send again if it does not
    // hold them. Offline the answer is "cannot tell yet": ask again when the network is back,
    // and show those as waiting meanwhile, not as synced.
    const reconciling = startReconciling(
      [() => reattachPending({ ...entryDeps(outbox), outbox })],
      {
        target: window,
        report: (unverified) => syncStore.reportPending('unverified', unverified),
      },
    )
    // The network can also go between sending one and hearing what became of it.
    const off = outbox.subscribe(() => {
      outbox
        .list()
        .then((rows) => {
          if (rows.some((r) => r.status === 'pending' && r.error !== null)) reconciling.note()
        })
        .catch(() => undefined)
    })
    return () => {
      off()
      reconciling.stop()
      syncStore.reportPending('unverified', 0)
    }
  }, [outbox])

  useEffect(() => {
    const refresh = (): void => {
      outbox
        .list()
        .then((rows) => syncStore.reportFailed(rows.filter((r) => r.status === 'failed').length))
        .catch(() => undefined) // IndexedDB blocked: the pill then ignores the outbox.
    }
    refresh()
    const off = outbox.subscribe(refresh)
    return () => {
      off()
      outbox.close()
    }
  }, [outbox])

  const rawItems = useMemo(() => withHeld(serverItems, held), [serverItems, held])
  const projection = useMemo(
    () => project({ items: rawItems, entries, drafts }),
    [rawItems, entries, drafts],
  )
  const stored = useMemo(
    () => ({ items: rawItems, entries, drafts, settings }),
    [rawItems, entries, drafts, settings],
  )

  const value = useMemo<DataValue>(() => {
    const ready = loaded.items && loaded.entries && loaded.settings
    // A listener that stops after the data has loaded does not take the screens (or the unsent
    // documents) away: they stay, with a note that they no longer update.
    const status: DataStatus =
      error?.kind === 'denied' ? 'denied' : ready ? 'ready' : error ? 'error' : 'loading'
    return {
      status,
      error,
      stale: error !== null && ready,
      serverConfirmed: Object.values(confirmed).every(Boolean),
      items: projection.items,
      movements: projection.movements,
      settings,
      receipts: projection.receipts,
      issueBatches: projection.issueBatches,
      counts: projection.counts,
      issueBatchesLoaded: loaded.entries && loaded.drafts,
      invalidDocs,
      stored,
      outbox,
    }
  }, [loaded, confirmed, error, projection, settings, invalidDocs, stored, outbox])

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}
