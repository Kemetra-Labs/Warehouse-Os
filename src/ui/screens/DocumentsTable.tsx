import { Link, useNavigate } from 'react-router'
import { countOf } from '../../domain/arabicCount'
import type { DocumentKind, StoreDocument } from '../../domain/documents'
import { formatDay } from '../../domain/fieldInput'
import { Bdi } from '../components/Bdi'
import styles from './Documents.module.css'
import { DOCUMENT_ICONS } from './documentIcons'

const KIND: Readonly<Record<DocumentKind, string>> = {
  receipt: 'استلام',
  issue: 'صرف',
  count: 'جرد',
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

/** The documents on a laptop: one ruled line each, so a month is read down a column. */
export function DocumentsTable({ documents }: { readonly documents: readonly StoreDocument[] }) {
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
              <Link to={d.link} aria-label={d.ref === '' ? 'محضر الجرد' : d.title}>
                {d.ref === '' ? 'المحضر' : d.ref}
              </Link>
            </td>
            <td className={styles.when}>
              <Bdi>{formatDay(d.businessDate)}</Bdi> <small>{weekdayOf(d.businessDate)}</small>
            </td>
            <td>{d.party}</td>
            <td>{d.numbers.length > 0 ? <Bdi>{d.numbers.join(', ')}</Bdi> : '—'}</td>
            <td className={styles.when}>{countOf(d.items, 'item')}</td>
            <td
              className={
                d.status === 'cancelled'
                  ? styles.cancelled
                  : d.status === 'draft'
                    ? styles.draft
                    : undefined
              }
            >
              {STATUS[d.status]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
