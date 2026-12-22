import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { useOutboxEntries } from '../../data/useOutboxEntries'
import styles from './More.module.css'

export interface MoreLink {
  readonly to: string
  readonly label: string
  readonly hint: string
  /** A drawn 24 px stroke icon. */
  readonly icon: string
}

/** Everything that is not a daily place, in one list. */
export const MORE_LINKS: readonly MoreLink[] = [
  {
    to: '/exports',
    label: 'التصدير والطباعة',
    hint: 'الأذون، سطور الإكسيل، والنسخة الاحتياطية',
    icon: 'M6 3h9l4 4v14H6zM15 3v4h4',
  },
  {
    to: '/import',
    label: 'الاستيراد',
    hint: 'ملف الإكسيل، مطابقة الأرصدة وأكواد الهيئة',
    icon: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  },
  {
    to: '/settings',
    label: 'الإعدادات',
    hint: 'بيانات المخزن والطباعة',
    icon: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  },
  {
    to: '/unsent',
    label: 'المستندات اللي ما اتبعتتش',
    hint: 'اللي مستني النت أو السيرفر رفضه',
    icon: 'M4 6l8 6 8-6M4 6h16v12H4z',
  },
  {
    to: '/items/new',
    label: 'صنف جديد',
    hint: 'إضافة صنف للقايمة',
    icon: 'M12 5v14M5 12h14',
  },
]

/** What the unsent screen holds: outbox entries (waiting or refused) and unreadable documents. */
function useUnsentCount(): number {
  const { outbox, invalidDocs } = useData()
  const open = useOutboxEntries(outbox).entries.filter((e) => e.status !== 'reviewed')
  return open.length + invalidDocs.length
}

/** "كمّل" chevron: points the way RTL reads on (towards the left). */
function Chevron() {
  return (
    <svg viewBox="0 0 16 16" className={styles.chevron} aria-hidden="true" focusable="false">
      <path d="M10 3L5 8l5 5" />
    </svg>
  )
}

/** The route `/more`: exports, import, settings, unsent documents and a new item. */
export function More() {
  const unsent = useUnsentCount()
  return (
    <section className={styles.screen} aria-labelledby="more-title">
      <h1 id="more-title" className={styles.title}>
        المزيد
      </h1>
      <ul className={styles.list}>
        {MORE_LINKS.map((l) => {
          const count = l.to === '/unsent' ? unsent : 0
          return (
            <li key={l.to}>
              <Link
                to={l.to}
                className={styles.row}
                aria-label={count > 0 ? `${l.label}: ${count} مستند` : undefined}
              >
                <svg
                  viewBox="0 0 24 24"
                  className={styles.icon}
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d={l.icon} />
                </svg>
                <span className={styles.text}>
                  <span className={styles.label}>{l.label}</span>
                  <small className={styles.hint}>{l.hint}</small>
                </span>
                {count > 0 ? (
                  <b className={styles.badge} data-testid="unsent-count">
                    {count}
                  </b>
                ) : null}
                <Chevron />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default More
