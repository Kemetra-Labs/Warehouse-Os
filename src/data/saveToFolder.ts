/**
 * The backup in a folder the person chose: one workbook a day, and the photos of invoices and
 * signed papers as files of their own, each written once. Nothing in the folder is ever deleted.
 */
import { pictureIdOf, type BackupPicture } from '../domain/backupPictures'
import { backupFileName } from '../excel/bytes'

export const PICTURES_FOLDER = 'صور الفواتير'
export const SIGNED_FOLDER = 'الورق الموقّع'

/** What this device wrote last, and how many documents were in it. */
export interface LastSave {
  readonly file: string
  readonly entries: number
}

export interface SaveWorkbookArgs {
  readonly dir: FileSystemDirectoryHandle
  readonly day: string
  readonly bytes: Uint8Array
  readonly entries: number
  readonly last: LastSave | null
}

/** TypeScript's DOM types lack the listing of a folder. */
type Listed = FileSystemDirectoryHandle & {
  entries(): AsyncIterable<[string, FileSystemHandle]>
}

/** The bytes go to a copy the browser swaps in at the end: a cut-off write changes nothing. */
async function write(
  dir: FileSystemDirectoryHandle,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true })
  const out = await handle.createWritable()
  try {
    await out.write(bytes.slice())
    await out.close()
  } catch (error) {
    await out.abort().catch(() => undefined)
    throw error
  }
}

/** Whether the folder holds this file with something in it. */
async function holds(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    return (await (await dir.getFileHandle(name)).getFile()).size > 0
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false
    throw error
  }
}

/**
 * Writes today's file. It takes the place of an earlier one of today only when this device wrote
 * that one last and it held no more documents: posted documents are never deleted, so fewer of them
 * means the store lost some, and the fuller copy is the one that is needed.
 */
export async function saveWorkbook(args: SaveWorkbookArgs): Promise<LastSave> {
  const { dir, day, bytes, entries, last } = args
  let file = backupFileName(day)
  // `…-2026-12-25.xlsx` or `…-2026-12-25-2.xlsx`.
  const ofToday = last?.file.startsWith(file.slice(0, -'.xlsx'.length)) ?? false
  if (last && ofToday && entries >= last.entries) file = last.file
  else for (let n = 2; await holds(dir, file); n += 1) file = backupFileName(`${day}-${n}`)
  await write(dir, file, bytes)
  return { file, entries }
}

export interface PicturesSaved {
  /** In the folder now. */
  readonly kept: number
  /** The store itself holds no such picture any more. */
  readonly gone: number
  /** Not read, because the server did not answer. The next save goes on from there. */
  readonly left: number
  /** The folder did not take them. The next save tries again. */
  readonly failed: number
}

/** These are about the folder or the drive, not about one file. */
const FOLDER_ERRORS = ['NotFoundError', 'NotAllowedError', 'QuotaExceededError']
const READ_TIMEOUT_MS = 30_000

export type ReadPicture = (fileId: string) => Promise<{ readonly url: string } | 'offline' | 'gone'>

async function savedIds(dir: FileSystemDirectoryHandle): Promise<Set<string>> {
  const ids = new Set<string>()
  for await (const [name, handle] of (dir as Listed).entries()) {
    const id = pictureIdOf(name)
    if (id === null || handle.kind !== 'file') continue
    // An empty one was cut off before anything was written.
    if ((await (handle as FileSystemFileHandle).getFile()).size > 0) ids.add(id)
  }
  return ids
}

const bytesOf = (url: string): Uint8Array =>
  Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))

/** The picture, or `offline` when no answer comes: one that hangs must not hold up the rest. */
async function readInTime(read: ReadPicture, fileId: string): ReturnType<ReadPicture> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'offline'>((resolve) => {
    timer = setTimeout(() => resolve('offline'), READ_TIMEOUT_MS)
  })
  try {
    return await Promise.race([read(fileId), late])
  } finally {
    clearTimeout(timer)
  }
}

/** Writes the pictures that are not in the folder yet, one after the other. */
export async function savePictures(
  dir: FileSystemDirectoryHandle,
  pictures: readonly BackupPicture[],
  read: ReadPicture,
  name: string = PICTURES_FOLDER,
): Promise<PicturesSaved> {
  if (pictures.length === 0) return { kept: 0, gone: 0, left: 0, failed: 0 }
  const folder = await dir.getDirectoryHandle(name, { create: true })
  const saved = await savedIds(folder)
  const missing = pictures.filter((p) => !saved.has(p.fileId))
  let kept = pictures.length - missing.length
  let gone = 0
  let failed = 0
  for (const { fileId, fileName } of missing) {
    const picture = await readInTime(read, fileId)
    if (picture === 'offline') break
    if (picture === 'gone') gone += 1
    else {
      try {
        await write(folder, fileName, bytesOf(picture.url))
        kept += 1
      } catch (error) {
        if (error instanceof DOMException && FOLDER_ERRORS.includes(error.name)) {
          return { kept, gone, left: 0, failed: pictures.length - kept - gone }
        }
        failed += 1
      }
    }
  }
  return { kept, gone, left: pictures.length - kept - gone - failed, failed }
}
