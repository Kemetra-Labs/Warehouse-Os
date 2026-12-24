import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { backupReminder } from '../../domain/backupReminder'
import { planLedgerExport } from '../../excel/ledgerPlan'
import { useNow } from '../useNow'
import styles from './HomePanels.module.css'

interface Job {
  readonly to: string
  readonly label: string
  readonly state: string
  readonly due: boolean
}

function backupState(days: number | null): string {
  if (days === null) return 'لسه ما اتعملتش'
  if (days === 0) return 'النهارده'
  return days === 1 ? 'امبارح' : `من ${days} يوم`
}

/** The desk jobs, on the laptop's home: what each one is waiting for, and the way to it. */
export function OfficeWork() {
  const { movements, settings, counts } = useData()
  const backup = backupReminder(settings.lastBackupAt, useNow())
  const rows = useMemo(
    () => planLedgerExport(movements, settings.lastLedgerExportedIds, () => null).rows.length,
    [movements, settings.lastLedgerExportedIds],
  )
  const openCount = counts.some((c) => c.status === 'draft')
  const jobs: readonly Job[] = [
    { to: '/reports/day', label: 'ورقة آخر اليوم', state: 'اعرض واطبع', due: false },
    { to: '/reports/monthly', label: 'كشف الحركة الشهري', state: 'اعرض واطبع', due: false },
    { to: '/reports/month-end', label: 'ملف آخر الشهر', state: 'اطبع الكل', due: false },
    { to: '/reports/reorder', label: 'كشف الطلبات', state: 'اعرض واطبع', due: false },
    { to: '/count', label: 'الجرد', state: openCount ? 'مفتوح' : 'ابدأ أو راجع', due: false },
    {
      to: '/exports',
      label: 'سطور للإكسيل',
      state: rows === 0 ? 'مفيش جديد' : `${rows} سطر جديد`,
      due: false,
    },
    {
      to: '/exports',
      label: 'النسخة الاحتياطية',
      state: backupState(backup.daysSince),
      due: backup.due,
    },
  ]
  return (
    <section className={styles.panel} aria-labelledby="office-work">
      <h2 id="office-work" className={styles.title}>
        شغل المكتب
      </h2>
      <ul className={styles.rows}>
        {jobs.map((j) => (
          <li key={j.label}>
            <Link to={j.to} className={styles.row}>
              <span className={styles.text}>
                <b>{j.label}</b>
              </span>
              <small data-due={j.due ? 'true' : undefined}>{j.state}</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
