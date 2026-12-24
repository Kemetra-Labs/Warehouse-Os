import { Link, useNavigate } from 'react-router'
import { countOf } from '../../domain/arabicCount'
import { foundNotes, type RecordKind, type StoreDocument } from '../../domain/documents'
import { formatDay } from '../../domain/fieldInput'
import { Bdi } from '../components/Bdi'
import styles from './Documents.module.css'
import { FoundNotes } from './FoundNotes'
import { DOCUMENT_ICONS } from './documentIcons'

const KIND: Readonly<Record<RecordKind, string>> = {
  receipt: 'استلام',
  issue: 'صرف',
  count: 'جرد',
  return: 'مرتجع',
  loan: 'سلفة',
  adjust: 'تسوية',
  import: 'إكسيل',
}

const STATUS: Readonly<Record<StoreDocument['status'], string>> = {
  posted: 'معتمد',
  draft: 'مسودة',
  cancelled: 'ملغي',
}

const WEEKDAY = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', timeZone: 'UTC' })

/** The name of a `YYYY-MM-DD` day, or nothing for a date that cannot be read. */
function weekdayOf(day: string): string {
  const at = new Date(`${day}T00:00:00Z`)
  return Number.isNaN(at.getTime()) ? '' : WEEKDAY.format(at)
}

/** A company or a number is typed freely: one that runs on without a space must still break. */
const breaking = (text: string): string | undefined =>
  text.split(/\s+/).some((word) => word.length > 16) ? styles.long : undefined

/** The documents on a laptop: one ruled line each, so a month is read down a column. */
export function DocumentsTable({
  documents,
  text,
}: {
  readonly documents: readonly StoreDocument[]
  /** What was searched for: a paper found by a note says which. */
  readonly text: string
}) {
  const navigate = useNavigate()
  return (
    <table className={styles.table} aria-label="المستندات">
      <thead>
        <tr>
          <th scope="col">النوع</th>
          <th scope="col">الرقم</th>
          <th scope="col">التاريخ</th>
          <th scope="col">المندوب / الشركة</th>
          <th scope="col">الأذون / الفاتورة</th>
          <th scope="col">الأصناف</th>
          <th scope="col">الحالة</th>
        </tr>
      </thead>
      <tbody>
        {documents.map((d) => (
          <tr
            key={d.key}
            data-testid="document"
            onClick={(e) => {
              // A number being selected to copy is not a wish to leave.
              if ((window.getSelection()?.toString() ?? '') !== '') return
              if (!(e.target instanceof Element) || e.target.closest('a') === null)
                void navigate(d.link)
            }}
          >
            <td className={styles.kind}>
              <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true" focusable="false">
                <path d={DOCUMENT_ICONS[d.kind]} />
              </svg>
              {KIND[d.kind]}
            </td>
            <td className={styles.ref}>
              {/* The number alone says little to a screen reader that lists the links. */}
              <Link
                to={d.link}
                className={breaking(d.ref)}
                aria-label={d.ref === '' ? `محضر الجرد ${formatDay(d.businessDate)}` : d.title}
              >
                {d.ref === '' ? 'محضر الجرد' : d.ref}
              </Link>
            </td>
            <td className={styles.when}>
              <Bdi>{formatDay(d.businessDate)}</Bdi> <small>{weekdayOf(d.businessDate)}</small>
            </td>
            <td>
              <span className={breaking(d.party)}>{d.party || d.item || '—'}</span>
              <FoundNotes notes={foundNotes(d, text)} />
            </td>
            <td>
              <span className={breaking(d.numbers.join(', '))}>
                {d.numbers.length > 0 ? <Bdi>{d.numbers.join(', ')}</Bdi> : '—'}
              </span>
            </td>
            <td className={styles.when}>{countOf(d.items, 'item')}</td>
            <td className={styles.state} data-state={d.status}>
              {STATUS[d.status]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
