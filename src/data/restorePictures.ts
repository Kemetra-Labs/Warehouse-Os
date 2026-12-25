/**
 * The photos of invoices and signed papers of a backup, put back from the files beside it. They are read one at a time,
 * as they are written: together they can be hundreds of megabytes.
 */
import { pictureIdOf } from '../domain/backupPictures'
import { invoiceFileSchema, type InvoicePage } from '../domain/invoicePages'
import type { ImportProgress, PlannedOp } from './importWriter'
import type { SignedPage } from '../domain/signedPapers'
import { RestoreWriteError } from './restoreWriter'

export interface PictureStore {
  commit(ops: readonly PlannedOp[]): Promise<void>
}

/** What tells the photos of one kind of paper from another's. Their pictures have the same limits. */
export interface PagesKind<P extends { readonly id: string }> {
  readonly pages: 'invoicePages' | 'signedPages'
  readonly files: 'invoiceFiles' | 'signedFiles'
  /** The id of the page's picture. */
  readonly pictureId: (page: P) => string
  /** What the picture's document says it belongs to. */
  readonly owner: (page: P) => Readonly<Record<string, string>>
}
export const INVOICE_PAGES: PagesKind<InvoicePage> = {
  pages: 'invoicePages',
  files: 'invoiceFiles',
  pictureId: (page) => page.fileId,
  owner: ({ receiptId }) => ({ receiptId }),
}
export const SIGNED_PAGES: PagesKind<SignedPage> = {
  pages: 'signedPages',
  files: 'signedFiles',
  pictureId: (page) => page.id,
  owner: ({ docId }) => ({ docId }),
}

/** The pages the database holds; null when it does not take them. */
export async function pagesHere<P>(
  read: () => Promise<readonly P[] | null>,
): Promise<readonly P[] | null> {
  try {
    return await read()
  } catch (err) {
    throw new RestoreWriteError(err)
  }
}

export interface PicturesPlan<P = unknown> {
  /** The pages to write. */
  readonly pages: readonly P[]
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

export function planPictures<P extends { readonly id: string }>(
  kind: PagesKind<P>,
  pages: readonly P[],
  files: ReadonlyMap<string, File>,
  here: readonly P[],
): PicturesPlan<P> {
  const { pictureId } = kind
  const ids = new Set(here.map((p) => p.id))
  // A picture is only ever written together with a page of it, so these are there.
  const stored = new Set(here.map(pictureId))
  const lacking = pages.filter((p) => !ids.has(p.id))
  const wanted = lacking.filter((p) => stored.has(pictureId(p)) || files.has(pictureId(p)))
  return {
    pages: wanted,
    pictures: new Set(wanted.map(pictureId).filter((id) => !stored.has(id))),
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

export interface RestorePicturesArgs<P extends { readonly id: string }> {
  readonly kind: PagesKind<P>
  readonly plan: PicturesPlan<P>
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

export async function restorePictures<P extends { readonly id: string }>(
  args: RestorePicturesArgs<P>,
): Promise<PicturesRestored> {
  const { kind, plan, files, store, onProgress } = args
  const totalOps = plan.pages.length
  let written = 0
  let doneOps = 0
  const step = (): void => onProgress?.({ doneOps: (doneOps += 1), totalOps })
  // The page a picture was taken for goes first, and its borrowers after it.
  const pages = [...plan.pages].sort(
    (a, b) => Number(b.id === kind.pictureId(b)) - Number(a.id === kind.pictureId(a)),
  )
  const sent = new Set<string>()
  const refused = new Set<string>()
  onProgress?.({ doneOps, totalOps })
  try {
    for (const page of pages) {
      const fileId = kind.pictureId(page)
      const ops: PlannedOp[] = [
        { collection: kind.pages, id: page.id, data: { ...page }, stamp: null, movements: 0 },
      ]
      if (plan.pictures.has(fileId) && !sent.has(fileId) && !refused.has(fileId)) {
        const picture = await readPicture(fileId, files.get(fileId))
        if (picture) {
          ops.unshift({
            collection: kind.files,
            id: fileId,
            data: { ...picture, ...kind.owner(page) },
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
