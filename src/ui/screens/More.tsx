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

/** The office reports: what the workbook used to be opened for. */
export const REPORT_LINKS: readonly MoreLink[] = [
  {
    to: '/reports/day',
    label: 'ورقة آخر اليوم',
    hint: 'كل اللي دخل وخرج ورجع في اليوم، للتوقيع',
    icon: 'M6 3h12v18H6zM9 8h6M9 12h6M9 17c1-2 2-2 3 0s2 0 3-1',
  },
  {
    to: '/reports/monthly',
    label: 'كشف الحركة الشهري',
    hint: 'أول المدة، الوارد، المنصرف، وآخر المدة',
    icon: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  },
  {
    to: '/reports/reorder',
    label: 'كشف الطلبات',
    hint: 'النافد واللي وصل حد الطلب، والكمية المقترحة',
    icon: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h4',
  },
  {
    to: '/reports/shortages',
    label: 'العجز والبدائل',
    hint: 'اللي اتطلب وماكانش موجود، واتصرف مكانه إيه',
    icon: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
  },
  {
    to: '/reports/stagnant',
    label: 'الأصناف الراكدة',
    hint: 'اللي واقف على الرف من شهور، وقيمته',
    icon: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  },
  {
    to: '/reports/prices',
    label: 'تغير الأسعار',
    hint: 'مين غلي ومين رخص، وبكام في المية',
    icon: 'M4 17l5-5 4 3 7-8M15 7h5v5',
  },
  {
    to: '/reports/reps',
    label: 'كشف حساب المندوب',
    hint: 'خد إيه، رجّع إيه، وقيمة الصافي',
    icon: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c1-4 4-6 8-6s7 2 8 6',
  },
  {
    to: '/reports/companies',
    label: 'كشف حساب الشركة',
    hint: 'الفاتورة قصاد اللي اتعدّ، وقيمة الناقص',
    icon: 'M4 20V8l8-4 8 4v12M9 20v-6h6v6M3 20h18',
  },
  {
    to: '/reports/expiry',
    label: 'الصلاحيات',
    hint: 'تشغيلات انتهت أو قربت تنتهي',
    icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 3',
  },
  {
    to: '/reports/batch',
    label: 'تتبّع تشغيلة',
    hint: 'لو تشغيلة اتسحبت: جات منين، وراحت فين',
    icon: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM14.5 14.5L20 20',
  },
  {
    to: '/reports/cards',
    label: 'كروت تعريف الأصناف',
    hint: 'كارت بالباركود لكل صنف على الرف',
    icon: 'M3 6h18v12H3zM7 10v4M10 10v4M13 10v4M17 10v4',
  },
]

/** Everything else that is not a daily place. */
export const MORE_LINKS: readonly MoreLink[] = [
  {
    to: '/count',
    label: 'الجرد',
    hint: 'عدّ الرف، راجع الفروق، واطبع المحضر',
    icon: 'M5 4h14v16H5zM8 12l3 3 5-6',
  },
  {
    to: '/company-return',
    label: 'مرتجع للشركة',
    hint: 'أصناف راجعة للشركة، بإذن مطبوع',
    icon: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2',
  },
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

function Links({
  links,
  unsent,
  label,
}: {
  readonly links: readonly MoreLink[]
  readonly unsent: number
  readonly label: string
}) {
  return (
    <ul className={styles.list} aria-label={label}>
      {links.map((l) => {
        const count = l.to === '/unsent' ? unsent : 0
        return (
          <li key={l.to}>
            <Link
              to={l.to}
              className={styles.row}
              aria-label={count > 0 ? `${l.label}: ${count} مستند` : undefined}
            >
              <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true" focusable="false">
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
  )
}

/** The route `/more`: the reports, then exports, import, settings, unsent and a new item. */
export function More() {
  const unsent = useUnsentCount()
  return (
    <section data-column="form" className={styles.screen} aria-labelledby="more-title">
      <h1 id="more-title" className={styles.title}>
        المزيد
      </h1>
      <h2 className={styles.group}>الكشوف</h2>
      <Links links={REPORT_LINKS} unsent={unsent} label="الكشوف" />
      <h2 className={styles.group}>المخزن والملفات</h2>
      <Links links={MORE_LINKS} unsent={unsent} label="المخزن والملفات" />
    </section>
  )
}

export default More
