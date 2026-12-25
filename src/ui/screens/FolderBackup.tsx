import { useState } from 'react'
import { useBackupFolder, type BackupFolder } from '../../app/BackupFolderProvider'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { FolderBackupNotice } from '../components/FolderBackupNotice'
import styles from './Exports.module.css'

const FAILED = 'ما قدرناش نفتح الفولدر ده. جرّب فولدر تاني.'

function statusOf({ state, pictures, whole }: BackupFolder): string {
  if (state === 'empty') return 'المخزن لسه فاضي، ومفيش حاجة تتحفظ.'
  if (state === 'waiting') return 'مستني النت والبيانات تتأكد من السيرفر، وبعدها النسخة هتتحفظ.'
  if (state === 'saving') return 'بيحفظ النسخة...'
  if (state === 'pictures')
    return 'النسخة اتحفظت، وبيحفظ صور الفواتير والورق الموقّع. سيب البرنامج مفتوح.'
  if (state !== 'saved' || !pictures) return ''
  const { kept, gone, left } = pictures
  return [
    whole
      ? 'النسخة اتحفظت.'
      : 'النسخة اتحفظت، بس ممكن تكون ناقصة: فيه مستندات لسه ما اتبعتتش، أو البرنامج مش قادر يقراها.',
    kept > 0 ? `صور الفواتير والورق الموقّع المحفوظة: ${kept}.` : '',
    left > 0 ? `باقي ${left} صورة ما قدرناش ننزّلها دلوقتي، وهتتحفظ المرة الجاية.` : '',
    gone > 0 ? `${gone} صورة مش موجودة على السيرفر أصلًا.` : '',
  ]
    .filter((part) => part !== '')
    .join(' ')
}

/** Chosen once: a backup in this folder each time the app opens on this device. */
export function FolderBackup() {
  const folder = useBackupFolder()
  const [error, setError] = useState<string | null>(null)
  if (!folder.supported) return null
  const { state, savedAt } = folder
  const status = statusOf(folder)
  const busy = state === 'saving' || state === 'pictures'
  const run = (job: () => Promise<void>): void => {
    setError(null)
    job().catch(() => setError(FAILED))
  }
  return (
    <section className={styles.card} aria-labelledby="folder-title">
      <h2 id="folder-title" className={styles.heading}>
        نسخة تلقائية في فولدر
      </h2>
      <p className={styles.note}>
        اختار فولدر مرة واحدة، وكل ما تفتح البرنامج على الجهاز ده وفيه نت، هتتحفظ فيه نسخة ومعاها
        صور فواتير الشركات والورق الموقّع. بيبقى فيه ملف لكل يوم، والبرنامج مش بيمسح القديم.
      </p>
      {state === 'none' ? (
        <>
          <p className={styles.note}>
            الأحسن يكون جوه فولدر جوجل درايف أو وان درايف اللي على اللاب، أو على فلاشة، عشان النسخة
            تفضل معاك لو اللاب نفسه حصله حاجة. اعمل فولدر جديد للنسخ، لأن المتصفح بيرفض «التنزيلات»
            و«سطح المكتب» نفسهم.
          </p>
          <div className={styles.actions}>
            <Button onClick={() => run(folder.choose)}>اختار الفولدر</Button>
          </div>
        </>
      ) : (
        <>
          <p className={styles.note} data-testid="folder-name">
            الفولدر: <Bdi>{folder.name}</Bdi>.{' '}
            {savedAt === null
              ? 'لسه ما اتحفظش فيه نسخة.'
              : `آخر نسخة: ${formatDay(cairoToday(new Date(savedAt)))}.`}
          </p>
          <FolderBackupNotice />
          {status === '' ? null : (
            <p
              className={state === 'saved' && folder.whole ? styles.done : styles.note}
              role="status"
              data-testid="folder-status"
            >
              {status}
            </p>
          )}
          <div className={styles.actions}>
            {state === 'saved' ? <Button onClick={folder.saveNow}>احفظ دلوقتي</Button> : null}
            <Button disabled={busy} onClick={() => run(folder.choose)}>
              غيّر الفولدر
            </Button>
            <Button disabled={busy} onClick={() => run(folder.stop)}>
              وقّف الحفظ التلقائي
            </Button>
          </div>
        </>
      )}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
