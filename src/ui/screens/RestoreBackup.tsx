import { useState, type ChangeEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { createRestoreStore } from '../../data/repos/restoreStore'
import type { ImportProgress } from '../../data/importWriter'
import {
  previewRestore,
  runRestore,
  type RestoreStore,
  type RestoreSummary,
} from '../../data/restoreWriter'
import {
  pagesHere,
  pictureFiles,
  planPictures,
  restorePictures,
  type PicturesPlan,
  type PicturesRestored,
} from '../../data/restorePictures'
import type { InvoicePage } from '../../domain/invoicePages'
import { readBackup, type BackupRead } from '../../excel/readBackup'
import { Button } from '../components/Button'
import { RestorePictures } from './RestorePictures'
import { RestorePreview } from './RestorePreview'
import { STALLED, useStalled } from '../useStalled'
import shared from './ImportParity.module.css'
import styles from './Exports.module.css'

const GENERIC_ERROR = 'حصلت مشكلة غير متوقعة. جرّب تاني.'
const SHOWN_ERRORS = 8

type Stage =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | {
      readonly kind: 'ready'
      readonly read: BackupRead
      readonly summary: RestoreSummary
      readonly here: readonly InvoicePage[] | null
    }
  | { readonly kind: 'writing'; readonly done: number; readonly total: number }
  | { readonly kind: 'done'; readonly summary: RestoreSummary; readonly pictures: PicturesRestored }

const NO_FILES: ReadonlyMap<string, File> = new Map()

/** What can be put back of the photos of invoices. Null when the rules do not take them. */
const picturesOf = (
  read: BackupRead,
  files: ReadonlyMap<string, File>,
  here: readonly InvoicePage[] | null,
): PicturesPlan | null => (here === null ? null : planPictures(read.invoicePages, files, here))

export interface RestoreBackupProps {
  /** The Firestore adapter; tests pass a fake. */
  readonly makeStore?: () => RestoreStore
}

/**
 * Puts the items, entries (documents with their movements and times) and drafts of a backup back. Nothing is written until the owner has seen
 * what would be: what the database already holds is left alone, so restoring into a live database
 * only fills in what is missing, and a run that stops can simply be run again.
 */
export function RestoreBackup({ makeStore = createRestoreStore }: RestoreBackupProps) {
  const { state } = useAuth()
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [errors, setErrors] = useState<readonly string[]>([])
  const [accepted, setAccepted] = useState(false)
  /** The photos in the folder that was chosen; null before one is. */
  const [files, setFiles] = useState<ReadonlyMap<string, File> | null>(null)

  const uid = state.status === 'signedIn' ? state.user.uid : null
  const busy = stage.kind === 'checking' || stage.kind === 'writing'

  const onFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || uid === null) return
    setErrors([])
    setAccepted(false)
    setFiles(null)
    setStage({ kind: 'checking' })
    try {
      const read = readBackup(await file.arrayBuffer())
      if (read.errors.length > 0) {
        setErrors(read.errors)
        setStage({ kind: 'idle' })
        return
      }
      const store = makeStore()
      const here = read.invoicePages.length > 0 ? await pagesHere(store) : []
      const summary = await previewRestore({
        store,
        items: read.items,
        entries: read.entries,
        drafts: read.drafts,
        photos: read.photos,
        orders: read.orders,
        pastOrders: read.pastOrders,
        kits: read.kits,
        settlements: read.settlements,
        parityWeeks: read.parityWeeks,
        settings: read.settings,
        ctx: { uid },
      })
      setStage({ kind: 'ready', read, summary, here })
    } catch (err) {
      setErrors([err instanceof Error && err.message !== '' ? err.message : GENERIC_ERROR])
      setStage({ kind: 'idle' })
    }
  }

  const apply = async (ready: Stage & { readonly kind: 'ready' }): Promise<void> => {
    const { read, summary } = ready
    if (uid === null) return
    setErrors([])
    setStage({ kind: 'writing', done: 0, total: summary.itemsToWrite + summary.movementsToWrite })
    try {
      const store = makeStore()
      const onProgress = (p: ImportProgress): void =>
        setStage({ kind: 'writing', done: p.doneOps, total: p.totalOps })
      const done = await runRestore({
        store,
        items: read.items,
        entries: read.entries,
        drafts: read.drafts,
        photos: read.photos,
        orders: read.orders,
        pastOrders: read.pastOrders,
        kits: read.kits,
        settlements: read.settlements,
        parityWeeks: read.parityWeeks,
        settings: read.settings,
        ctx: { uid },
        onProgress,
      })
      let pictures: PicturesRestored = { written: 0, skipped: 0 }
      if (read.invoicePages.length > 0) {
        // Asked again: a run that was cut off may have left some, and none is written twice.
        const chosen = files ?? NO_FILES
        const plan = picturesOf(read, chosen, await pagesHere(store))
        if (plan) {
          const { written, skipped } =
            plan.pages.length > 0
              ? await restorePictures({ plan, files: chosen, store, onProgress })
              : pictures
          pictures = { written, skipped: skipped + plan.missing }
        }
      }
      setStage({ kind: 'done', summary: done, pictures })
    } catch (err) {
      setErrors([err instanceof Error && err.message !== '' ? err.message : GENERIC_ERROR])
      setStage(ready)
    }
  }

  const stalled = useStalled(
    stage.kind === 'writing' ? `${stage.done}` : stage.kind === 'checking' ? 'checking' : null,
  )
  const ready = stage.kind === 'ready' ? stage : null
  const pictures = ready ? picturesOf(ready.read, files ?? NO_FILES, ready.here) : null
  const nothing =
    ready !== null &&
    ready.summary.batchCount === 0 &&
    ready.summary.settings === null &&
    (pictures?.pages.length ?? 0) === 0

  return (
    <section className={styles.card} aria-labelledby="restore-title">
      <h2 id="restore-title" className={styles.heading}>
        استعادة من نسخة احتياطية
      </h2>
      <p className={styles.note}>
        اختار ملف النسخة الاحتياطية (.xlsx). بتتستعاد الأصناف والمستندات بحركاتها ومواعيدها،
        والمسودات، والإعدادات وسجل السطور اللي اتلصقت في الإكسيل. اللي موجود فعلًا في البرنامج
        بيتساب زي ما هو، فمفيش حاجة بتتكرر أو بتتمسح.
      </p>
      <label className={`${shared.pick} ${busy ? shared.disabled : ''}`}>
        اختار ملف النسخة الاحتياطية
        <input
          className={shared.file}
          type="file"
          accept=".xlsx"
          aria-label="ملف النسخة الاحتياطية"
          disabled={busy || uid === null}
          onChange={(e) => void onFile(e)}
        />
      </label>

      {errors.length > 0 ? (
        <div role="alert" className={styles.error} data-testid="restore-errors">
          <p>{errors.length === 1 ? errors[0] : 'الملف فيه مشاكل، ومفيش حاجة اتستعادت:'}</p>
          {errors.length > 1 ? (
            <ul>
              {errors.slice(0, SHOWN_ERRORS).map((m) => (
                <li key={m}>{m}</li>
              ))}
              {errors.length > SHOWN_ERRORS ? (
                <li>… و {errors.length - SHOWN_ERRORS} كمان</li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}

      {stage.kind === 'checking' ? <p className={styles.note}>بيراجع الملف...</p> : null}
      {ready ? (
        <>
          <RestorePreview read={ready.read} summary={ready.summary} />
          {ready.read.invoicePages.length > 0 ? (
            <RestorePictures
              count={ready.read.invoicePages.length}
              plan={pictures}
              chosen={files !== null}
              onFiles={(list) => setFiles(pictureFiles(list))}
            />
          ) : null}
          {ready.read.doubts.length > 0 && !nothing ? (
            <label className={shared.accept}>
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span>عرفت إن الملف مش سليم بالكامل، وموافق أرجّع الموجود فيه.</span>
            </label>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              disabled={nothing || (ready.read.doubts.length > 0 && !accepted)}
              onClick={() => void apply(ready)}
            >
              {nothing ? 'مفيش حاجة تتستعاد' : 'استعد دلوقتي'}
            </Button>
          </div>
        </>
      ) : null}
      {stage.kind === 'writing' ? (
        <p className={styles.note} role="status">
          بيستعيد... {stage.done} من {stage.total}
        </p>
      ) : null}
      {stalled ? (
        <p className={styles.warning} role="alert" data-testid="stalled">
          {STALLED}
        </p>
      ) : null}
      {stage.kind === 'done' ? (
        <p className={styles.done} role="status" data-testid="restore-done">
          اتستعاد {stage.summary.itemsToWrite} صنف و{stage.summary.movementsToWrite} حركة
          {stage.summary.draftsToWrite > 0 ? ` و${stage.summary.draftsToWrite} مسودة` : ''}
          {stage.summary.photosToWrite > 0 ? ` و${stage.summary.photosToWrite} صورة` : ''}
          {stage.summary.ordersToWrite > 0 ? ` و${stage.summary.ordersToWrite} سجل طلب` : ''}
          {stage.summary.pastOrdersToWrite > 0
            ? ` و${stage.summary.pastOrdersToWrite} طلب قديم`
            : ''}
          {stage.summary.kitsToWrite > 0 ? ` و${stage.summary.kitsToWrite} طقم` : ''}
          {stage.summary.settlementsToWrite > 0
            ? ` و${stage.summary.settlementsToWrite} تسوية ناقص`
            : ''}
          {stage.summary.parityWeeksToWrite > 0
            ? ` و${stage.summary.parityWeeksToWrite} مقارنة بالإكسيل`
            : ''}
          {stage.pictures.written > 0 ? ` و${stage.pictures.written} صورة فاتورة` : ''}.
        </p>
      ) : null}
      {stage.kind === 'done' && stage.pictures.skipped > 0 ? (
        <p className={styles.warning} role="alert">
          {stage.pictures.skipped} صورة فاتورة ما رجعتش: مش موجودة في الفولدر اللي اخترته أو مش
          مقروءة. لو لقيتها، اختار ملف النسخة تاني ومعاه الفولدر، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
    </section>
  )
}
