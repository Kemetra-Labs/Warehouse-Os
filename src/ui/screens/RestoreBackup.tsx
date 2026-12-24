import { useState, type ChangeEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { createRestoreStore } from '../../data/repos/restoreStore'
import {
  previewRestore,
  runRestore,
  type RestoreStore,
  type RestoreSummary,
} from '../../data/restoreWriter'
import { readBackup, type BackupRead } from '../../excel/readBackup'
import { Button } from '../components/Button'
import { STALLED, useStalled } from '../useStalled'
import shared from './ImportParity.module.css'
import styles from './Exports.module.css'

const GENERIC_ERROR = 'حصلت مشكلة غير متوقعة. جرّب تاني.'
const SHOWN_ERRORS = 8

type Stage =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'ready'; readonly read: BackupRead; readonly summary: RestoreSummary }
  | { readonly kind: 'writing'; readonly done: number; readonly total: number }
  | { readonly kind: 'done'; readonly summary: RestoreSummary }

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

  const uid = state.status === 'signedIn' ? state.user.uid : null
  const busy = stage.kind === 'checking' || stage.kind === 'writing'

  const onFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || uid === null) return
    setErrors([])
    setStage({ kind: 'checking' })
    try {
      const read = readBackup(await file.arrayBuffer())
      if (read.errors.length > 0) {
        setErrors(read.errors)
        setStage({ kind: 'idle' })
        return
      }
      const summary = await previewRestore({
        store: makeStore(),
        items: read.items,
        entries: read.entries,
        drafts: read.drafts,
        photos: read.photos,
        orders: read.orders,
        pastOrders: read.pastOrders,
        kits: read.kits,
        settlements: read.settlements,
        settings: read.settings,
        ctx: { uid },
      })
      setStage({ kind: 'ready', read, summary })
    } catch (err) {
      setErrors([err instanceof Error && err.message !== '' ? err.message : GENERIC_ERROR])
      setStage({ kind: 'idle' })
    }
  }

  const apply = async (read: BackupRead, summary: RestoreSummary): Promise<void> => {
    if (uid === null) return
    setErrors([])
    setStage({ kind: 'writing', done: 0, total: summary.itemsToWrite + summary.movementsToWrite })
    try {
      const done = await runRestore({
        store: makeStore(),
        items: read.items,
        entries: read.entries,
        drafts: read.drafts,
        photos: read.photos,
        orders: read.orders,
        pastOrders: read.pastOrders,
        kits: read.kits,
        settlements: read.settlements,
        settings: read.settings,
        ctx: { uid },
        onProgress: (p) => setStage({ kind: 'writing', done: p.doneOps, total: p.totalOps }),
      })
      setStage({ kind: 'done', summary: done })
    } catch (err) {
      setErrors([err instanceof Error && err.message !== '' ? err.message : GENERIC_ERROR])
      setStage({ kind: 'ready', read, summary })
    }
  }

  const stalled = useStalled(
    stage.kind === 'writing' ? `${stage.done}` : stage.kind === 'checking' ? 'checking' : null,
  )
  const ready = stage.kind === 'ready' ? stage : null
  const nothing =
    ready !== null && ready.summary.batchCount === 0 && ready.summary.settings === null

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
          <ul className={styles.list} aria-label="ملخص الاستعادة" data-testid="restore-summary">
            <li>
              أصناف هتتضاف: <b>{ready.summary.itemsToWrite}</b> (موجود قبل كده:{' '}
              {ready.summary.itemsSkipped})
            </li>
            <li>
              حركات هتتضاف: <b>{ready.summary.movementsToWrite}</b> (موجود قبل كده:{' '}
              {ready.summary.movementsSkipped})
            </li>
            <li>
              مستندات هتتضاف: <b>{ready.summary.entriesToWrite}</b>
            </li>
            {ready.summary.draftsToWrite > 0 ? (
              <li>
                مسودات هتتضاف: <b>{ready.summary.draftsToWrite}</b>
              </li>
            ) : null}
            {ready.summary.photosToWrite > 0 ? (
              <li>
                صور هتتضاف: <b>{ready.summary.photosToWrite}</b> (الحجم الصغير)
              </li>
            ) : null}
            {ready.summary.ordersToWrite > 0 ? (
              <li>
                سجلات طلبات هتتضاف: <b>{ready.summary.ordersToWrite}</b>
              </li>
            ) : null}
            {ready.summary.pastOrdersToWrite > 0 ? (
              <li>
                طلبات قديمة هتتضاف: <b>{ready.summary.pastOrdersToWrite}</b>
              </li>
            ) : null}
            {ready.summary.kitsToWrite > 0 ? (
              <li>
                أطقم هتتضاف: <b>{ready.summary.kitsToWrite}</b>
              </li>
            ) : null}
            {ready.summary.settlementsToWrite > 0 ? (
              <li>
                تسويات ناقص هتتضاف: <b>{ready.summary.settlementsToWrite}</b>
              </li>
            ) : null}
            {ready.summary.settings ? <li>الإعدادات وسجل اللصق في الإكسيل هيرجعوا.</li> : null}
          </ul>
          {ready.read.settings === null ? (
            <p className={styles.warning} role="alert">
              النسخة دي قديمة ومفيهاش سجل السطور اللي اتلصقت في الإكسيل. بعد الاستعادة، السطور دي
              هتظهر تاني في التصدير. راجعها قبل ما تلصق عشان ما تتكررش.
            </p>
          ) : null}
          {ready.summary.photosRefused > 0 ? (
            <p className={styles.warning} role="alert">
              في النسخة {ready.summary.photosRefused} صورة مش هترجع دلوقتي، لأن قواعد السيرفر قديمة.
              انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
            </p>
          ) : null}
          {ready.summary.pastOrdersRefused > 0 ? (
            <p className={styles.warning} role="alert">
              في النسخة {ready.summary.pastOrdersRefused} طلب قديم مش هيرجع دلوقتي، لأن قواعد
              السيرفر قديمة. انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
            </p>
          ) : null}
          {ready.summary.kitsRefused > 0 ? (
            <p className={styles.warning} role="alert">
              في النسخة {ready.summary.kitsRefused} طقم مش هيرجع دلوقتي، لأن قواعد السيرفر قديمة.
              انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
            </p>
          ) : null}
          {ready.summary.settlementsRefused > 0 ? (
            <p className={styles.warning} role="alert">
              في النسخة {ready.summary.settlementsRefused} تسوية ناقص مش هترجع دلوقتي، لأن قواعد
              السيرفر قديمة. انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
            </p>
          ) : null}
          {ready.summary.ordersRefused > 0 ? (
            <p className={styles.warning} role="alert">
              في النسخة {ready.summary.ordersRefused} طلب في الطريق مش هيرجع دلوقتي، لأن قواعد
              السيرفر قديمة. انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              disabled={nothing}
              onClick={() => void apply(ready.read, ready.summary)}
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
          .
        </p>
      ) : null}
    </section>
  )
}
