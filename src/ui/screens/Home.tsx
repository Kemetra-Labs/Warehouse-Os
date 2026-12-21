import { Link } from 'react-router'
import { useLedger } from '../../data/useLedger'
import { BackupReminder } from '../components/BackupReminder'
import styles from './Home.module.css'
import { DuplicateNumbers } from './DuplicateNumbers'
import { Tile } from './HomeTile'
import { NeedsAttention } from './NeedsAttention'
import { OpenBatches, OpenDrafts } from './OpenDrafts'

const ICON_RECEIVE = 'M12 4v12M6 10l6 6 6-6M4 20h16'
const ICON_ISSUE = 'M12 20V8M6 14l6-6 6 6M4 4h16'

/**
 * Home, "today": the board (three state tiles, each opening its filtered list), the two jobs, the
 * documents left open, then what needs attention.
 */
export function Home() {
  const { tally, rows } = useLedger()
  return (
    <div className={styles.screen}>
      <h1 className={styles.title}>الرئيسية</h1>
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
      <nav className={styles.actions} aria-label="العمليات">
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
      <DuplicateNumbers />
      <BackupReminder />
      <OpenBatches />
      <OpenDrafts />
      {rows.length === 0 ? (
        <p className={styles.note}>
          المخزن لسه فاضي. <Link to="/import">استورد ملف الإكسيل</Link>
        </p>
      ) : null}
      <NeedsAttention />
    </div>
  )
}
