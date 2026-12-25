import { useData } from '../../data/DataProvider'
import { backupReminder } from '../../domain/backupReminder'
import { useNow } from '../useNow'
import { ExportBackup } from './ExportBackup'
import { ExportLedger } from './ExportLedger'
import { ExportPrints } from './ExportPrints'
import { FolderBackup } from './FolderBackup'
import { RestoreBackup } from './RestoreBackup'
import styles from './Exports.module.css'
import { usePageBar } from '../components/PageBar'
import { isTraining } from '../../training/mode'
import { NotInTraining } from '../../training/NotInTraining'

/** Printable documents, ledger rows for the workbook, and the backup (US6). */
export default function Exports() {
  usePageBar('التصدير والطباعة')
  const { status, settings } = useData()
  // One reversed button on the screen: the backup when it is due, otherwise the ledger rows.
  const backupDue = backupReminder(settings.lastBackupAt, useNow()).due
  return (
    <div className={styles.screen}>
      <h1 data-page-title className={styles.title}>
        التصدير والطباعة
      </h1>
      {status === 'ready' ? (
        <>
          {/* A file of made-up documents must never reach the workbook or a restore. */}
          {isTraining() ? (
            <NotInTraining what="النسخة الاحتياطية وسطور الإكسيل والاسترجاع" />
          ) : (
            <>
              <ExportBackup primary={backupDue} />
              <FolderBackup />
              <ExportLedger primary={!backupDue} />
            </>
          )}
          <ExportPrints />
          {isTraining() ? null : <RestoreBackup />}
        </>
      ) : (
        <p className={styles.note}>جاري التحميل...</p>
      )}
    </div>
  )
}
