/**
 * IndexedDB outbox (research R12). No Firebase imports: the "is it already on the server"
 * check is injected, so this module is testable with fake-indexeddb.
 */

/**
 * A person closes a failed entry: `reviewed` (the server holds another version of it) or `dropped`
 * (they do not want it sent). Both are kept to look at and no longer counted.
 */
export type OutboxStatus = 'pending' | 'failed' | 'reviewed' | 'dropped'

export interface OutboxEntry {
  readonly id: string
  readonly kind: string
  readonly payload: unknown
  readonly status: OutboxStatus
  /** On a pending entry: it was sent, and what the server made of it is not known yet. */
  readonly error: string | null
  readonly createdAt: number
}

export type NewOutboxEntry = Pick<OutboxEntry, 'id' | 'kind' | 'payload'>

/** Still waiting for the server or for a person. */
export const isOpenEntry = (e: Pick<OutboxEntry, 'status'>): boolean =>
  e.status !== 'reviewed' && e.status !== 'dropped'

export interface Outbox {
  put(entry: NewOutboxEntry): Promise<void>
  /** All of them in one transaction: every one is held, or none. */
  putAll(entries: readonly NewOutboxEntry[]): Promise<void>
  markAcked(id: string): Promise<void>
  markFailed(id: string, error: string): Promise<void>
  /** The server could not be asked what became of it: it stays pending, with the reason. */
  markUnanswered(id: string, error: string): Promise<void>
  /** Failed -> reviewed: the payload stays. Any other status is left alone. */
  markReviewed(id: string): Promise<void>
  /** Failed -> dropped, all in one transaction: the payloads stay. Any other status is left alone. */
  markDropped(ids: readonly string[]): Promise<void>
  /** Dropped -> failed, with the reason it had. Any other status is left alone. */
  restore(id: string): Promise<void>
  list(): Promise<OutboxEntry[]>
  subscribe(listener: () => void): () => void
  close(): void
}

export interface OutboxOptions {
  readonly dbName?: string
  readonly factory?: IDBFactory
  readonly now?: () => number
}

const STORE = 'entries'
const DEFAULT_DB = 'warehouse-outbox'

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function openDb(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
}

export function createOutbox(options: OutboxOptions = {}): Outbox {
  const factory = options.factory ?? indexedDB
  const now = options.now ?? Date.now
  const listeners = new Set<() => void>()
  let dbPromise: Promise<IDBDatabase> | null = null

  const db = (): Promise<IDBDatabase> => {
    dbPromise ??= openDb(factory, options.dbName ?? DEFAULT_DB)
    return dbPromise
  }

  const store = async (mode: IDBTransactionMode): Promise<IDBObjectStore> =>
    (await db()).transaction(STORE, mode).objectStore(STORE)

  const notify = (): void => {
    for (const l of [...listeners]) l()
  }

  const write = async (entry: OutboxEntry): Promise<void> => {
    await requestToPromise((await store('readwrite')).put(entry))
  }

  const get = async (id: string): Promise<OutboxEntry | undefined> =>
    requestToPromise((await store('readonly')).get(id)) as Promise<OutboxEntry | undefined>

  const mark =
    (status: OutboxStatus) =>
    async (id: string, error: string): Promise<void> => {
      const current = await get(id)
      if (!current) return
      await write({ ...current, status, error })
      notify()
    }

  /** Moves the entries that are still `from`, read and written in one transaction. */
  const move = async (
    ids: readonly string[],
    from: OutboxStatus,
    to: OutboxStatus,
  ): Promise<void> => {
    const tx = (await db()).transaction(STORE, 'readwrite')
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    })
    const entries = tx.objectStore(STORE)
    for (const id of ids) {
      const req = entries.get(id) as IDBRequest<OutboxEntry | undefined>
      req.onsuccess = () => {
        if (req.result?.status === from) entries.put({ ...req.result, status: to })
      }
    }
    await done
    notify()
  }

  const markAcked = async (id: string): Promise<void> => {
    await requestToPromise((await store('readwrite')).delete(id))
    notify()
  }

  return {
    async put(entry) {
      // A second try is not a new document: it keeps the time it was first put here.
      const createdAt = (await get(entry.id))?.createdAt ?? now()
      await write({ ...entry, status: 'pending', error: null, createdAt })
      notify()
    },
    async putAll(entries) {
      const rows: OutboxEntry[] = []
      for (const entry of entries) {
        const createdAt = (await get(entry.id))?.createdAt ?? now()
        rows.push({ ...entry, status: 'pending', error: null, createdAt })
      }
      const tx = (await db()).transaction(STORE, 'readwrite')
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write failed'))
      })
      try {
        for (const row of rows) tx.objectStore(STORE).put(row)
      } catch (err) {
        // A row that cannot be written throws here: the ones before it must not stay.
        done.catch(() => undefined)
        tx.abort()
        throw err
      }
      await done
      notify()
    },
    markAcked,
    markFailed: mark('failed'),
    markUnanswered: mark('pending'),
    markReviewed: (id) => move([id], 'failed', 'reviewed'),
    markDropped: (ids) => move(ids, 'failed', 'dropped'),
    restore: (id) => move([id], 'dropped', 'failed'),
    async list() {
      const all = (await requestToPromise((await store('readonly')).getAll())) as OutboxEntry[]
      return [...all].sort((a, b) => a.createdAt - b.createdAt)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    close() {
      void dbPromise?.then((d) => d.close())
      dbPromise = null
    },
  }
}
