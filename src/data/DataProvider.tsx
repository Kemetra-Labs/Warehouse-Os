import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  project,
  type IssueRow,
  type MovementRow,
  type ReceiptRow,
  type StoredDraft,
  type StoredEntry,
} from '../domain/entry'
import type { Item, Settings } from '../domain/types'
import { DEFAULT_SETTINGS } from './convert'
import type { DataError } from './listener'
import { createOutbox, type Outbox } from './outbox'
import { reattachPending } from './post'
import { startReconciling } from './reconcileAll'
import { entryDeps, subscribeDrafts, subscribeEntries } from './repos/entries'
import { subscribeItems } from './repos/items'
import type { InvalidDoc } from './repos/shared'
import { subscribeSettings } from './repos/settings'
import { syncStore } from './sync'

export type DataStatus = 'loading' | 'ready' | 'denied' | 'error'

export interface DataValue {
  readonly status: DataStatus
  readonly error: DataError | null
  /** Items with `priceMinor` as the price in use (derived from the ledger). */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly settings: Settings
  /** Receipts of every status: drafts, posted, cancelled. */
  readonly receipts: readonly ReceiptRow[]
  /** Issue batches of every status. */
  readonly issueBatches: readonly IssueRow[]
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

type InvalidBy = Readonly<Record<string, readonly InvalidDoc[]>>

/**
 * One live listener per collection (items, entries, drafts, settings). Everything the screens
 * read is projected from them; the outbox feeds failures to the sync pill.
 */
export function DataProvider({ children }: { readonly children: ReactNode }) {
  const outbox = useMemo(() => createOutbox(), [])
  const [rawItems, setRawItems] = useState<readonly Item[]>([])
  const [entries, setEntries] = useState<readonly StoredEntry[]>([])
  const [drafts, setDrafts] = useState<readonly StoredDraft[]>([])
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState<Loaded>({
    items: false,
    entries: false,
    drafts: false,
    settings: false,
  })
  const [error, setError] = useState<DataError | null>(null)
  const [invalidBy, setInvalidBy] = useState<InvalidBy>({})

  useEffect(() => {
    const mark = (key: keyof Loaded): void => setLoaded((l) => (l[key] ? l : { ...l, [key]: true }))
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
            setRawItems(rows)
            syncStore.reportPending('items', meta.pendingCount)
            mark('items')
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
            mark('entries')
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
            mark('drafts')
          },
          onError: fail,
        },
        invalid('drafts'),
      ),
      subscribeSettings({
        onData: (s, meta) => {
          setSettings(s)
          syncStore.reportPending('settings', meta.pendingCount)
          mark('settings')
        },
        onError: fail,
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  const invalidDocs = useMemo(() => Object.values(invalidBy).flat(), [invalidBy])
  useEffect(() => syncStore.reportInvalid(invalidDocs.length), [invalidDocs])

  useEffect(() => {
    // Entries that were waiting when the app closed: ask the server, send again if it does not
    // hold them. Offline the answer is "cannot tell yet": ask again when the network is back,
    // and show those as waiting meanwhile, not as synced.
    const stop = startReconciling([() => reattachPending({ ...entryDeps(outbox), outbox })], {
      target: window,
      report: (unverified) => syncStore.reportPending('unverified', unverified),
    })
    return () => {
      stop()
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
    const status: DataStatus = error
      ? error.kind === 'denied'
        ? 'denied'
        : 'error'
      : ready
        ? 'ready'
        : 'loading'
    return {
      status,
      error,
      items: projection.items,
      movements: projection.movements,
      settings,
      receipts: projection.receipts,
      issueBatches: projection.issueBatches,
      issueBatchesLoaded: loaded.entries && loaded.drafts,
      invalidDocs,
      stored,
      outbox,
    }
  }, [loaded, error, projection, settings, invalidDocs, stored, outbox])

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}
