/**
 * The invoice photos of a backup, put back from the files beside it. They are read one at a time,
 * as they are written: together they can be hundreds of megabytes.
 */
import { pictureIdOf } from '../domain/backupPictures'
import { invoiceFileSchema, type InvoicePage } from '../domain/invoicePages'
import type { ImportProgress, PlannedOp } from './importWriter'
import { RestoreWriteError, type RestoreStore } from './restoreWriter'

export interface PictureStore {
  commit(ops: readonly PlannedOp[]): Promise<void>
}

/** The pages the database holds; null when it does not take them. */
export async function pagesHere(
  store: Pick<RestoreStore, 'invoicePages'>,
): Promise<readonly InvoicePage[] | null> {
  try {
    return await store.invoicePages()
  } catch (err) {
    throw new RestoreWriteError(err)
  }
}

export interface PicturesPlan {
  /** The pages to write. */
  readonly pages: readonly InvoicePage[]
  /** The pictures to write with them, by id. */
  readonly pictures: ReadonlySet<string>
  /** Pages the store holds already. */
  readonly already: number
  /** Pages whose picture was not among the files. */
  readonly missing: number
}

/** The photos among everything else in the folder, by id. */
export function pictureFiles(files: readonly File[]): ReadonlyMap<string, File> {
  return new Map(
    files.flatMap((file) => {
      const id = pictureIdOf(file.name)
      return id === null || file.size === 0 ? [] : [[id, file] as const]
    }),
  )
}

export function planPictures(
  pages: readonly InvoicePage[],
  files: ReadonlyMap<string, File>,
  here: readonly InvoicePage[],
): PicturesPlan {
  const ids = new Set(here.map((p) => p.id))
  // A picture is only ever written together with a page of it, so these are there.
  const stored = new Set(here.map((p) => p.fileId))
  const lacking = pages.filter((p) => !ids.has(p.id))
  const wanted = lacking.filter((p) => stored.has(p.fileId) || files.has(p.fileId))
  return {
    pages: wanted,
    pictures: new Set(wanted.map((p) => p.fileId).filter((id) => !stored.has(id))),
    already: pages.length - lacking.length,
    missing: lacking.length - wanted.length,
  }
}

const dataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('the picture could not be read'))
    // Whatever type the system gives the file, this is what the rules take.
    reader.readAsDataURL(file.slice(0, file.size, 'image/jpeg'))
  })

const pageOp = (page: InvoicePage): PlannedOp => ({
  collection: 'invoicePages',
  id: page.id,
  data: { ...page },
  stamp: null,
  movements: 0,
})

export interface RestorePicturesArgs {
  readonly plan: PicturesPlan
  readonly files: ReadonlyMap<string, File>
  readonly store: PictureStore
  readonly onProgress?: (p: ImportProgress) => void
}

export interface PicturesRestored {
  readonly written: number
  /** Pages whose picture could not be read, or is not one the store takes. */
  readonly skipped: number
}

/** The picture as the store keeps it; null when the file cannot be read or is not such a one. */
async function readPicture(id: string, file: File | undefined) {
  if (!file) return null
  try {
    return invoiceFileSchema.safeParse({ id, image: await dataUrl(file) }).data ?? null
  } catch {
    return null // The drive was taken out, or the file has gone since the folder was chosen.
  }
}

export async function restorePictures(args: RestorePicturesArgs): Promise<PicturesRestored> {
  const { plan, files, store, onProgress } = args
  const totalOps = plan.pages.length
  let written = 0
  let doneOps = 0
  const step = (): void => onProgress?.({ doneOps: (doneOps += 1), totalOps })
  // The page a picture was taken for goes first, and its borrowers after it.
  const pages = [...plan.pages].sort(
    (a, b) => Number(b.id === b.fileId) - Number(a.id === a.fileId),
  )
  const sent = new Set<string>()
  const refused = new Set<string>()
  onProgress?.({ doneOps, totalOps })
  try {
    for (const page of pages) {
      const { fileId, receiptId } = page
      const ops = [pageOp(page)]
      if (plan.pictures.has(fileId) && !sent.has(fileId) && !refused.has(fileId)) {
        const picture = await readPicture(fileId, files.get(fileId))
        if (picture) {
          ops.unshift({
            collection: 'invoiceFiles',
            id: fileId,
            data: { ...picture, receiptId },
            stamp: 'updatedAt',
            movements: 0,
          })
          sent.add(fileId)
        } else refused.add(fileId)
      }
      if (!refused.has(fileId)) {
        await store.commit(ops)
        written += 1
      }
      step()
    }
  } catch (err) {
    throw new RestoreWriteError(err)
  }
  return { written, skipped: totalOps - written }
}
