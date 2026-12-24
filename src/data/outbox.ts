/**
 * IndexedDB outbox (research R12). No Firebase imports: the "is it already on the server"
 * check is injected, so this module is testable with fake-indexeddb.
 */
import { outboxName } from '../training/mode'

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
  /** Names one sending of it: an answer to an older one says nothing of what is held now. */
  readonly attempt?: string
}

export type NewOutboxEntry = Pick<OutboxEntry, 'id' | 'kind' | 'payload'>

/** Still waiting for the server or for a person. */
export const isOpenEntry = (e: Pick<OutboxEntry, 'status'>): boolean =>
  e.status !== 'reviewed' && e.status !== 'dropped'

export interface Outbox {
  /** Resolves to the attempt that the answer has to name. */
  put(entry: NewOutboxEntry): Promise<string>
  /** All of them in one transaction: every one is held, or none. */
  putAll(entries: readonly NewOutboxEntry[]): Promise<readonly string[]>
  /** The server holds it: it goes, unless another attempt took its place. */
  markAcked(id: string, attempt?: string): Promise<void>
  /** Pending -> failed. A closed entry, or another attempt, is left alone. */
  markFailed(id: string, error: string, attempt?: string): Promise<void>
  /** The server could not be asked what became of it: it stays pending, with the reason. */
  markUnanswered(id: string, error: string, attempt?: string): Promise<void>
  /** Failed -> pending, to send it again. Null when it is no longer what the caller saw. */
  reopen(row: Pick<OutboxEntry, 'id' | 'attempt'>): Promise<string | null>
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
    dbPromise ??= openDb(factory, options.dbName ?? outboxName())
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

  /**
   * Reads and writes the entries in one transaction, so nothing changes in between. `next` gives
   * the row to keep, null to delete it, or undefined to leave it alone.
   */
  const change = async (
    ids: readonly string[],
    next: (row: OutboxEntry) => OutboxEntry | null | undefined,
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
        const row = req.result && next(req.result)
        if (row === null) entries.delete(id)
        else if (row) entries.put(row)
      }
    }
    await done
    notify()
  }

  const isAttempt = (row: OutboxEntry, attempt: string | undefined): boolean =>
    attempt === undefined || row.attempt === attempt

  const answer =
    (status: 'failed' | 'pending') =>
    (id: string, error: string, attempt?: string): Promise<void> =>
      change([id], (row) =>
        row.status === 'pending' && isAttempt(row, attempt) ? { ...row, status, error } : undefined,
      )

  const move = (ids: readonly string[], from: OutboxStatus, to: OutboxStatus): Promise<void> =>
    change(ids, (row) => (row.status === from ? { ...row, status: to } : undefined))

  return {
    async put(entry) {
      // A second try is not a new document: it keeps the time it was first put here.
      const createdAt = (await get(entry.id))?.createdAt ?? now()
      const attempt = crypto.randomUUID()
      await write({ ...entry, status: 'pending', error: null, createdAt, attempt })
      notify()
      return attempt
    },
    async putAll(entries) {
      const rows: (OutboxEntry & { readonly attempt: string })[] = []
      for (const entry of entries) {
        const createdAt = (await get(entry.id))?.createdAt ?? now()
        const attempt = crypto.randomUUID()
        rows.push({ ...entry, status: 'pending', error: null, createdAt, attempt })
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
      return rows.map((r) => r.attempt)
    },
    markAcked: (id, attempt) => change([id], (row) => (isAttempt(row, attempt) ? null : undefined)),
    markFailed: answer('failed'),
    markUnanswered: answer('pending'),
    async reopen({ id, attempt: seen }) {
      const attempt = crypto.randomUUID()
      let claimed = false
      await change([id], (row) => {
        claimed = row.status === 'failed' && row.attempt === seen
        return claimed ? { ...row, status: 'pending', error: null, attempt } : undefined
      })
      return claimed ? attempt : null
    },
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
