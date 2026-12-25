/**
 * Which folder this device saves its backups in. A folder's handle can only be kept in IndexedDB:
 * no other storage of the browser takes one.
 */
import type { LastSave } from './saveToFolder'

export interface FolderRecord {
  readonly dir: FileSystemDirectoryHandle
  readonly last: LastSave | null
  /** When the last file was written, in ms. */
  readonly savedAt: number | null
}

export interface FolderRecords {
  read(): Promise<FolderRecord | null>
  write(record: FolderRecord): Promise<void>
  clear(): Promise<void>
}

const DB = 'warehouse-backup-folder'
const STORE = 'folder'
const KEY = 'chosen'

const settled = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })

export function createFolderRecords(factory?: IDBFactory): FolderRecords {
  const run = async <T>(
    mode: IDBTransactionMode,
    ask: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const opening = (factory ?? indexedDB).open(DB, 1)
    opening.onupgradeneeded = () => void opening.result.createObjectStore(STORE)
    const db = await settled(opening)
    try {
      return await settled(ask(db.transaction(STORE, mode).objectStore(STORE)))
    } finally {
      db.close()
    }
  }
  return {
    read: async () =>
      ((await run('readonly', (s) => s.get(KEY))) as FolderRecord | undefined) ?? null,
    write: async (record) => void (await run('readwrite', (s) => s.put(record, KEY))),
    clear: async () => void (await run('readwrite', (s) => s.delete(KEY))),
  }
}
