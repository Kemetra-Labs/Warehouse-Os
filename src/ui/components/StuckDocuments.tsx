import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { stuckDocuments } from '../../data/unsent'
import { useOutboxEntries } from '../../data/useOutboxEntries'
import { useNow } from '../useNow'
import styles from './BackupReminder.module.css'

/** Warns when posted documents have been on this device alone for over a day: losing it loses them. */
export function StuckDocuments() {
  const { outbox } = useData()
  const { entries } = useOutboxEntries(outbox)
  const { count, days } = stuckDocuments(entries, useNow())
  if (count === 0) return null
  return (
    <p className={styles.banner} role="status" data-testid="stuck-documents">
      {count === 1 ? 'فيه مستند موجود' : `فيه مستندات (${count}) موجودة`} على الجهاز ده بس{' '}
      {days === 1 ? 'من امبارح' : `من ${days} يوم`}. وصّله بالنت عشان ما تضيعش.{' '}
      <Link to="/unsent">شوفها</Link>
    </p>
  )
}
