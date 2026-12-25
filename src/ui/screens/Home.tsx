import { Link } from 'react-router'
import { useLedger } from '../../data/useLedger'
import { BackupReminder } from '../components/BackupReminder'
import { FolderBackupNotice } from '../components/FolderBackupNotice'
import { StuckDocuments } from '../components/StuckDocuments'
import styles from './Home.module.css'
import { DuplicateNumbers } from './DuplicateNumbers'
import { RepeatedDeliveries } from './RepeatedDeliveries'
import { Tile } from './HomeTile'
import { ItemClashes } from './ItemClashes'
import { LatestDocuments } from './LatestDocuments'
import { useWide } from './movements/useWide'
import { NeedsAttention } from './NeedsAttention'
import { OfficeWork } from './OfficeWork'
import { OpenWork } from './OpenDrafts'
import { Today } from './Today'

const ICON_RECEIVE = 'M12 4v12M6 10l6 6 6-6M4 20h16'
const ICON_ISSUE = 'M12 20V8M6 14l6-6 6 6M4 4h16'

function Board() {
  const { tally } = useLedger()
  return (
    <section className={styles.tiles} aria-label="ملخص المخزن">
      <Tile
        value={tally.out}
        label="نافد"
        tone="short"
        glyph="M4 4l8 8M12 4l-8 8"
        to="/items?filter=out"
      />
      <Tile
        value={tally.needsReorder}
        label="تحتاج طلب"
        tone="attn"
        glyph="M8 3v6M8 12.5v.5"
        to="/items?filter=reorder"
      />
      <Tile
        value={tally.pendingSettlements}
        label="تسويات معلّقة"
        tone="count"
        glyph="M4 6h8M4 10h8"
        to="/items?filter=pending"
      />
    </section>
  )
}

function Jobs() {
  return (
    <nav className={styles.actions} data-jobs-dock aria-label="العمليات">
      <Link to="/receive" className={`${styles.action} ${styles.receive}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={ICON_RECEIVE} />
        </svg>
        استلام طلبية جديدة
      </Link>
      <Link to="/issue" className={styles.action}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={ICON_ISSUE} />
        </svg>
        صرف لمندوب
      </Link>
    </nav>
  )
}

/** What was left open, and what must not wait. */
function Open() {
  return (
    <>
      <ItemClashes />
      <RepeatedDeliveries />
      <DuplicateNumbers />
      <OpenWork />
      <StuckDocuments />
      <BackupReminder />
      <FolderBackupNotice />
    </>
  )
}

/**
 * Home, "today". On a phone, in the order of a working day: the document left open, what is
 * waiting on someone, the board (three state tiles, each opening its filtered list), what needs
 * attention and the last documents,
 * with the two jobs fixed above the navigation. On a laptop the jobs are in the rail, and home is a desk: what needs attention
 * as a table, with the open and last documents and the office jobs beside it.
 */
export function Home() {
  const { rows } = useLedger()
  const wide = useWide()
  const empty =
    rows.length === 0 ? (
      <p className={styles.note}>
        المخزن لسه فاضي. <Link to="/import">استورد ملف الإكسيل</Link>
      </p>
    ) : null
  const title = <h1 className={styles.title}>الرئيسية</h1>
  if (wide) {
    return (
      <div className={styles.screen}>
        {title}
        <Board />
        {empty}
        <div className={styles.desk}>
          <div className={styles.column}>
            <Today />
            <NeedsAttention max={14} table />
          </div>
          <div className={styles.column}>
            <Open />
            <LatestDocuments max={6} />
            <OfficeWork />
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className={styles.screen}>
      {title}
      <Open />
      <Today />
      <Board />
      {empty}
      <NeedsAttention max={6} />
      <LatestDocuments max={3} />
      <Jobs />
    </div>
  )
}
