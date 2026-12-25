import { useState } from 'react'
import { toMillis } from '../../data/convert'
import { useData } from '../../data/DataProvider'
import { useKits } from '../../data/KitsProvider'
import { useParityWeeks } from '../../data/ParityWeeksProvider'
import { useSettlements } from '../../data/SettlementsProvider'
import { isOpenEntry } from '../../data/outbox'
import { useOutboxEntries } from '../../data/useOutboxEntries'
import { markBackupDone } from '../../data/repos/settings'
import { useOrders } from '../../data/OrdersProvider'
import { usePastOrders } from '../../data/PastOrdersProvider'
import { usePhotos } from '../../data/PhotosProvider'
import { backupReminder } from '../../domain/backupReminder'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import { Button } from '../components/Button'
import { useNow } from '../useNow'
import { downloadBackup, saveBackupTo } from './exportActions'
import { canChoosePlace } from './saveDownload'
import styles from './Exports.module.css'

const FAILED = 'ما قدرناش نعمل النسخة الاحتياطية. جرّب تاني.'
const INCOMPLETE =
  'النسخة اتعملت، بس ممكن تكون ناقصة: فيه بيانات لسه ما اتأكدتش من السيرفر. اعمل نسخة تانية لما النت يرجع والحالة تبقى «متزامن».'
const NOT_RECORDED = 'النسخة اتعملت، بس ما قدرناش نسجّل تاريخها. التذكير ممكن يظهر تاني.'

export interface ExportBackupProps {
  /** The backup is the screen's next step (it is due): its button is the reversed one. */
  readonly primary?: boolean
}

/** FR-062: a full copy of items, movements and documents, and the 7-day reminder. */
export function ExportBackup({ primary = false }: ExportBackupProps) {
  const {
    items,
    movements,
    receipts,
    issueBatches,
    counts,
    settings,
    stored,
    outbox,
    serverConfirmed,
  } = useData()
  const { photos, confirmed: photosConfirmed, denied: noPhotos } = usePhotos()
  const { orders, confirmed: ordersConfirmed, denied: noOrders } = useOrders()
  const { past, confirmed: pastConfirmed, denied: noPast } = usePastOrders()
  const { kits, confirmed: kitsConfirmed, denied: noKits } = useKits()
  const { settlements, confirmed: settlementsConfirmed, denied: noSettlements } = useSettlements()
  const { parityWeeks, confirmed: weeksConfirmed, denied: noWeeks } = useParityWeeks()
  const { entries: unsent } = useOutboxEntries(outbox)
  // Read from this device alone, the file may miss what another one posted; and a document still
  // waiting here could be refused. Such a file must not quiet the reminder.
  const complete =
    serverConfirmed &&
    (photosConfirmed || noPhotos) &&
    (ordersConfirmed || noOrders) &&
    (pastConfirmed || noPast) &&
    (kitsConfirmed || noKits) &&
    (settlementsConfirmed || noSettlements) &&
    (weeksConfirmed || noWeeks) &&
    !unsent.some(isOpenEntry) &&
    navigator.onLine
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const placed = canChoosePlace()

  const now = useNow()
  const reminder = backupReminder(settings.lastBackupAt, now)
  const lastMs = toMillis(settings.lastBackupAt)

  const run = (toPlace: boolean): void => {
    const data = {
      items,
      movements,
      receipts,
      issueBatches,
      counts,
      stored: {
        ...stored,
        photos: [...photos.values()],
        orders,
        pastOrders: past,
        kits,
        settlements,
        parityWeeks,
      },
    }
    setBusy(true)
    setError(null)
    setDone(null)
    const saved = toPlace ? saveBackupTo(data) : downloadBackup(data).then(() => true)
    saved
      .then((ok) => {
        if (!ok) return
        if (!complete) return setError(INCOMPLETE)
        setDone(toPlace ? 'النسخة اتحفظت في المكان اللي اخترته.' : 'النسخة نزلت على الجهاز ده.')
        // Settles on the server ack, so offline it stays queued. Not awaited.
        markBackupDone().catch(() => setError(NOT_RECORDED))
      })
      .catch(() => setError(FAILED))
      .finally(() => setBusy(false))
  }

  const last =
    lastMs > 0
      ? `آخر نسخة: ${formatDay(cairoToday(new Date(lastMs)))}${reminder.due ? ' (عدّى عليها أكتر من 7 أيام)' : ''}`
      : 'لسه ما اتعملتش نسخة احتياطية.'

  return (
    <section className={styles.card} aria-labelledby="backup-title">
      <h2 id="backup-title" className={styles.heading}>
        نسخة احتياطية
      </h2>
      <p className={styles.note}>
        ملف إكسيل فيه كل الأصناف والحركات والمستندات بكل بياناتها، وصور الأصناف بحجمها الصغير. صور
        فواتير الشركات والورق الموقّع مش فيه. لازم يتحفظ في مكان تاني غير الجهاز: فلاشة أو جوجل
        درايف.
      </p>
      <p className={reminder.due ? styles.warning : styles.note} data-testid="backup-status">
        {last}
      </p>
      <div className={styles.actions}>
        {placed ? (
          <Button
            variant={primary ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={() => run(true)}
          >
            {busy ? 'جاري التجهيز...' : 'احفظ نسخة في مكان تختاره'}
          </Button>
        ) : null}
        <Button
          variant={primary && !placed ? 'primary' : 'secondary'}
          disabled={busy}
          onClick={() => run(false)}
        >
          {busy && !placed ? 'جاري التجهيز...' : 'نزّل نسخة احتياطية'}
        </Button>
      </div>
      {done ? (
        <p className={styles.done} role="status" data-testid="backup-done">
          {done}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
