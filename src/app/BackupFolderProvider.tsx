import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createFolderRecords, type FolderRecord, type FolderRecords } from '../data/folderRecord'
import { readInvoiceFile } from '../data/repos/invoicePages'
import { readSignedFile } from '../data/repos/signedPages'
import { markBackupDone } from '../data/repos/settings'
import {
  savePictures,
  saveWorkbook,
  SIGNED_FOLDER,
  type PicturesSaved,
  type ReadPicture,
} from '../data/saveToFolder'
import { backupPictures, signedPictures, type BackupPicture } from '../domain/backupPictures'
import { loans } from '../domain/loan'
import { vouchers } from '../domain/signedPapers'
import { supplierReturns } from '../domain/supplierReturn'
import type { BackupData } from '../excel/backup'
import { isTraining } from '../training/mode'
import { useBackupData } from '../ui/useBackupData'
import { useCairoToday } from '../ui/useCairoToday'

/** The parts of the File System Access API used here; TypeScript's DOM types lack them. */
interface FolderPicker {
  showDirectoryPicker?: (options: {
    id: string
    mode: 'readwrite'
    startIn: 'documents'
  }) => Promise<FileSystemDirectoryHandle>
}
type Permitted = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}
const WRITE = { mode: 'readwrite' } as const

/**
 * `ask`: the browser wants the person's permission again. `waiting`: the server has not been heard.
 * `empty`: there is nothing to save. `pictures`: the workbook is saved and the photos are on their way.
 */
export type FolderState =
  'none' | 'ask' | 'empty' | 'waiting' | 'saving' | 'pictures' | 'saved' | 'missing' | 'failed'

export interface BackupFolder {
  /** False where the browser cannot open a folder, and in training. */
  readonly supported: boolean
  readonly name: string
  readonly state: FolderState
  readonly savedAt: number | null
  /** What was saved holds every document there is: none waited here, or could not be read. */
  readonly whole: boolean
  /** What became of the photos in this run; null before they were gone through. */
  readonly pictures: PicturesSaved | null
  /** Asks for the folder. Only right after a tap: browsers refuse it otherwise. */
  choose(): Promise<void>
  /** Asks for the permission. As above. False when it was not given. */
  allow(): Promise<boolean>
  saveNow(): void
  stop(): Promise<void>
}

const nothing = (): Promise<void> => Promise.resolve()
const NONE: BackupFolder = {
  supported: false,
  name: '',
  state: 'none',
  savedAt: null,
  whole: true,
  pictures: null,
  choose: nothing,
  allow: () => Promise.resolve(false),
  saveNow: () => undefined,
  stop: nothing,
}

const BackupFolderContext = createContext<BackupFolder>(NONE)
export const useBackupFolder = (): BackupFolder => useContext(BackupFolderContext)

/** The save this page made, or tried: one for each day it is open. */
interface Run {
  readonly state: 'saving' | 'pictures' | 'saved' | 'missing' | 'failed'
  readonly day: string
  readonly complete: boolean
  readonly pictures: PicturesSaved | null
}

/** The app opens and draws first; a burst of arriving data is let through. */
const START_AFTER_MS = 4_000
/** A laptop that wakes on a new day finds its connection dead only after a while. */
const NEW_DAY_AFTER_MS = 60_000

const NO_PICTURES: PicturesSaved = { kept: 0, gone: 0, left: 0, failed: 0 }

/** The photos of invoices, then those of signed papers, each kind in a folder of its own. */
async function saveAllPictures(
  dir: FileSystemDirectoryHandle,
  data: BackupData,
): Promise<PicturesSaved> {
  const { receipts, issueBatches, movements, stored } = data
  const save = (list: readonly BackupPicture[], read: ReadPicture, name?: string) =>
    savePictures(dir, list, read, name).catch((): PicturesSaved => ({
      ...NO_PICTURES,
      failed: list.length,
    }))
  const invoices = await save(backupPictures(stored.invoicePages ?? [], receipts), readInvoiceFile)
  const pages = stored.signedPages ?? []
  if (pages.length === 0) return invoices
  const permits = vouchers(receipts, issueBatches, supplierReturns(movements), loans(movements))
  const signed = await save(signedPictures(pages, permits), readSignedFile, SIGNED_FOLDER)
  return {
    kept: invoices.kept + signed.kept,
    gone: invoices.gone + signed.gone,
    left: invoices.left + signed.left,
    failed: invoices.failed + signed.failed,
  }
}

const isNamed = (error: unknown, name: string): boolean =>
  error instanceof DOMException && error.name === name

const supported = (): boolean =>
  !isTraining() && typeof (window as FolderPicker).showDirectoryPicker === 'function'

const defaultRecords = createFolderRecords()

export interface BackupFolderProviderProps {
  readonly children: ReactNode
  /** Tests pass a fake. */
  readonly records?: FolderRecords
}

/** Saves a backup in the chosen folder each time the app opens, once the server has been heard. */
export function BackupFolderProvider(props: BackupFolderProviderProps) {
  return supported() ? <Saving {...props} /> : props.children
}

function Saving({ children, records = defaultRecords }: BackupFolderProviderProps) {
  const { data, confirmed, complete } = useBackupData()
  const day = useCairoToday()
  const [record, setRecord] = useState<FolderRecord | null>(null)
  const [permission, setPermission] = useState<PermissionState>('prompt')
  const [run, setRun] = useState<Run | null>(null)
  /** Goes up when the folder changes: a save that is still at the old one says nothing more. */
  const folder = useRef(0)

  const take = useCallback((next: FolderRecord | null, state: PermissionState): void => {
    folder.current += 1
    setRecord(next)
    setPermission(state)
    setRun(null)
  }, [])

  useEffect(() => {
    let live = true
    void (async () => {
      const kept = await records.read()
      if (!kept) return
      const state = await (kept.dir as Permitted).queryPermission(WRITE)
      if (live) take(kept, state)
    })().catch(() => undefined) // IndexedDB blocked: no folder is remembered.
    return () => {
      live = false
    }
  }, [records, take])

  const save = useCallback(async (): Promise<void> => {
    if (!record) return
    const { dir } = record
    const mine = folder.current
    const say = (state: Run['state'], pictures: PicturesSaved | null = null): void => {
      if (mine === folder.current) setRun({ state, day, complete, pictures })
    }
    say('saving')
    try {
      const { backupFile } = await import('../excel/backup')
      const { bytes } = await backupFile(data, day)
      const entries = data.stored.entries.length
      const last = await saveWorkbook({ dir, day, bytes, entries, last: record.last })
      if (mine === folder.current) {
        const next = { dir, last, savedAt: Date.now() }
        setRecord(next)
        await records.write(next).catch(() => undefined)
      }
      // Settles on the server's answer. If it is lost, the reminder only shows again.
      if (complete) markBackupDone().catch(() => undefined)
      say('pictures')
      say('saved', await saveAllPictures(dir, data))
    } catch (error) {
      const state = await (dir as Permitted)
        .queryPermission(WRITE)
        .catch((): PermissionState => 'granted')
      if (mine === folder.current) setPermission(state)
      say(isNamed(error, 'NotFoundError') ? 'missing' : 'failed')
    }
  }, [record, data, day, complete, records])

  const busy = run?.state === 'saving' || run?.state === 'pictures'
  // An empty store is not worth a file, and could be one that was lost.
  const worth = data.items.length > 0 || data.stored.entries.length > 0
  const ready = record !== null && permission === 'granted' && confirmed && worth
  const due = ready && !busy && (run === null || run.day !== day || (complete && !run.complete))
  const newDay = run !== null && run.day !== day
  useEffect(() => {
    if (!due) return
    const timer = setTimeout(() => void save(), newDay ? NEW_DAY_AFTER_MS : START_AFTER_MS)
    return () => clearTimeout(timer)
  }, [due, newDay, save])

  const value = useMemo<BackupFolder>(() => {
    const state: FolderState =
      record === null
        ? 'none'
        : permission !== 'granted'
          ? 'ask'
          : (run?.state ?? (confirmed && !worth ? 'empty' : 'waiting'))
    return {
      supported: true,
      name: record?.dir.name ?? '',
      state,
      savedAt: record?.savedAt ?? null,
      whole: run?.complete ?? true,
      pictures: run?.pictures ?? null,
      async choose() {
        let dir: FileSystemDirectoryHandle
        try {
          dir = await (window as FolderPicker).showDirectoryPicker!({
            id: 'warehouse-backup',
            startIn: 'documents',
            ...WRITE,
          })
        } catch (error) {
          if (isNamed(error, 'AbortError')) return
          throw error
        }
        // The same folder again goes on from what was written there.
        // Read now: a save can have ended while the question was open.
        const kept = await records.read()
        const next =
          kept && (await kept.dir.isSameEntry(dir))
            ? { ...kept, dir }
            : { dir, last: null, savedAt: null }
        await records.write(next)
        take(next, await (dir as Permitted).queryPermission(WRITE))
      },
      async allow() {
        if (!record) return false
        const state = await (record.dir as Permitted).requestPermission(WRITE)
        setPermission(state)
        if (state !== 'granted') return false
        setRun(null)
        return true
      },
      saveNow: () => setRun(null),
      async stop() {
        await records.clear()
        take(null, 'prompt')
      },
    }
  }, [record, permission, run, records, take, confirmed, worth])

  return <BackupFolderContext.Provider value={value}>{children}</BackupFolderContext.Provider>
}
