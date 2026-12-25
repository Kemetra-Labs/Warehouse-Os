import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useOnline } from '../../app/useOnline'
import { useData } from '../../data/DataProvider'
import { useOrders } from '../../data/OrdersProvider'
import { useSettlements } from '../../data/SettlementsProvider'
import { useSignedPages } from '../../data/SignedPagesProvider'
import { useVouchers } from '../../data/useVouchers'
import { useLedger } from '../../data/useLedger'
import { countOf, daysAgo } from '../../domain/arabicCount'
import { formatExpiry } from '../../domain/fieldInput'
import { loans, openLoans } from '../../domain/loan'
import { followShortages } from '../../domain/missing'
import { daysBetween, lateOrders, onTheWay } from '../../domain/orders'
import { toSignedPaper } from '../../domain/signedPapers'
import { EXPIRY_SOON_DAYS, expiryAlerts } from '../../domain/reports'
import { NO_SUPPLIER } from '../../domain/supplierStatement'
import { Bdi } from '../components/Bdi'
import { ItemName } from '../components/ItemName'
import { useCairoToday } from '../useCairoToday'
import styles from './Today.module.css'

interface Waiting {
  readonly key: string
  /** Where it is dealt with. */
  readonly to: string
  readonly title: ReactNode
  readonly detail: ReactNode
}

interface Group {
  readonly label: string
  /** The most pressing thing in it, said while it is folded. */
  readonly hint: string
  readonly rows: readonly Waiting[]
  /** What the rows cannot know. */
  readonly caveat?: string
  readonly all: { readonly to: string; readonly label: string }
}

/** The rest are behind the group's link. */
const SHOWN = 5

const SIDE = { lent: 'سلّفناه', borrowed: 'استلفناه' } as const

/** Everything waiting on someone, by kind, and what is not known yet. */
function useWaiting(): { readonly groups: readonly Group[]; readonly unknown: readonly string[] } {
  const { movements, receipts, items } = useData()
  const { rows } = useLedger()
  const { orders, ...ordersState } = useOrders()
  const { settlements, ...settlementsState } = useSettlements()
  const { unsigned, known: signedKnown } = useVouchers()
  const today = useCairoToday()

  const expiring = useMemo(
    () => expiryAlerts(rows, movements, today).filter((a) => a.level !== 'later'),
    [rows, movements, today],
  )
  const late = useMemo(
    () => lateOrders(onTheWay(orders, movements), today),
    [orders, movements, today],
  )
  const missing = useMemo(
    () => followShortages(receipts, settlements).filter((s) => s.remaining > 0),
    [receipts, settlements],
  )
  const lent = useMemo(
    () => openLoans(loans(movements)).sort((a, b) => a.day.localeCompare(b.day)),
    [movements],
  )
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])

  const nameOf = (code: string): ReactNode => {
    const item = byCode.get(code)
    return item ? <ItemName item={item} /> : <Bdi>{code}</Bdi>
  }
  const age = (day: string): string => daysAgo(daysBetween(day, today))
  const oldest = (day: string | undefined): string => (day ? `أقدمها ${age(day)}` : '')

  // Refused means the rules are older than the collection, so there are none.
  const ordersKnown = ordersState.loaded || ordersState.denied
  const closingsKnown = settlementsState.loaded || settlementsState.denied
  // With nothing short there is nothing that could have been closed.
  const missingKnown = closingsKnown || missing.length === 0
  const expired = expiring.filter((a) => a.level === 'expired').length

  const groups: readonly Group[] = [
    {
      label: 'صلاحيات انتهت أو قربت',
      hint:
        expired > 0
          ? `${expired} عدّى تاريخها`
          : `أقربها ${formatExpiry(expiring[0]?.expiry ?? null)}`,
      rows: expiring.map((a) => ({
        key: [a.itemCode, a.batchNo ?? '', a.expiry ?? ''].join('|'),
        to: `/items/${encodeURIComponent(a.itemCode)}`,
        title: <ItemName item={a.item} />,
        detail: (
          <>
            {a.level === 'expired' ? 'انتهت' : 'تنتهي'} <Bdi>{formatExpiry(a.expiry)}</Bdi>
            {a.batchNo === null ? null : (
              <>
                {' '}
                · تشغيلة <Bdi>{a.batchNo}</Bdi>
              </>
            )}{' '}
            · بالكتير {countOf(a.atMost, 'piece')}
          </>
        ),
      })),
      caveat: 'الصرف مش بيسجّل التشغيلة، فممكن تكون خلصت. بص على الرف واتأكد.',
      all: { to: '/reports/expiry', label: 'افتح الصلاحيات' },
    },
    {
      label: 'طلبات اتأخرت',
      hint: oldest(late[0]?.orderedOn),
      rows: late.map((o) => ({
        key: o.itemCode,
        to: '/reports/reorder#coming',
        title: nameOf(o.itemCode),
        detail: `اتطلب ${age(o.orderedOn)} · لسه جاي ${countOf(o.left, 'piece')}`,
      })),
      all: { to: '/reports/reorder', label: 'افتح كشف الطلبات' },
    },
    {
      label: 'ناقص من الشركات',
      hint: oldest(missing[0]?.day),
      rows: missingKnown
        ? missing.map((s) => ({
            key: s.key,
            to: `/reports/missing?name=${encodeURIComponent(s.supplier || NO_SUPPLIER)}`,
            title: nameOf(s.itemCode),
            detail: `${s.supplier || NO_SUPPLIER} · الباقي ${countOf(s.remaining, 'piece')} · ${age(s.day)}`,
          }))
        : [],
      all: { to: '/reports/missing', label: 'افتح متابعة الناقص' },
    },
    {
      label: 'سلف لسه مفتوحة',
      hint: oldest(lent[0]?.day),
      rows: lent.map((l) => ({
        key: l.id,
        to: `/loans/${l.id}`,
        title: `${SIDE[l.side]} · ${l.hospital}`,
        detail:
          l.over > 0
            ? 'رجع أكتر من المطلوب، راجعه'
            : `الباقي ${countOf(l.left, 'piece')} · ${age(l.day)}`,
      })),
      all: { to: '/loans', label: 'افتح السلف' },
    },
    {
      label: 'أذون من غير ورقة موقّعة',
      hint: oldest(unsigned[0]?.businessDate),
      rows: unsigned.map((v) => ({
        key: v.docId,
        to: toSignedPaper(v),
        title: v.title,
        detail: `${v.party} · ${age(v.businessDate)}`,
      })),
      all: { to: '/signed', label: 'امسح الورق بالكاميرا' },
    },
  ]
  return {
    groups: groups.filter((g) => g.rows.length > 0),
    unknown: [
      ...(ordersKnown ? [] : ['الطلبات اللي في الطريق']),
      ...(missingKnown ? [] : ['اللي اتقفل من الناقص']),
      ...(signedKnown ? [] : ['الورق الموقّع']),
    ],
  }
}

function Fold({ group }: { readonly group: Group }) {
  const { label, hint, rows, caveat, all } = group
  return (
    <details className={styles.group}>
      <summary>
        <span className={styles.text}>
          <b>{label}</b>
          <small>{hint}</small>
        </span>
        <strong>{rows.length}</strong>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M3 6l5 5 5-5" />
        </svg>
      </summary>
      {caveat ? <p className={styles.caveat}>{caveat}</p> : null}
      <ul aria-label={label}>
        {rows.slice(0, SHOWN).map((r) => (
          <li key={r.key}>
            <Link to={r.to} className={styles.row}>
              <b>{r.title}</b>
              <small>{r.detail}</small>
            </Link>
          </li>
        ))}
      </ul>
      <Link to={all.to} className={styles.all}>
        {all.label}
        {rows.length > SHOWN ? ` (${rows.length})` : ''}
      </Link>
    </details>
  )
}

/**
 * المطلوب منك النهارده: what waits on the storekeeper outside the balances. Batches near their date,
 * orders that are late, pieces a company still owes, loans still open and permits whose signed paper was
 * not photographed. Each kind is a row that
 * unfolds, and each thing in it opens where it is dealt with.
 */
export function Today() {
  const { items } = useData()
  const { groups, unknown } = useWaiting()
  const online = useOnline()
  // Under rules older than signed papers, nothing can be said of them.
  const { denied: noSigned } = useSignedPages()
  if (items.length === 0) return null
  return (
    <section className={styles.panel} aria-labelledby="today">
      <h2 id="today" className={styles.title}>
        المطلوب منك النهارده
      </h2>
      {groups.length > 0 ? (
        <div className={styles.groups}>
          {groups.map((g) => (
            <Fold key={g.label} group={g} />
          ))}
        </div>
      ) : unknown.length === 0 ? (
        <p className={styles.note}>
          مفيش صلاحيات هتنتهي خلال {EXPIRY_SOON_DAYS} يوم، ولا طلبات اتأخرت، ولا ناقص من الشركات،
          ولا سلف مفتوحة{noSigned ? '' : '، ولا أذون من غير ورقة موقّعة'}.
        </p>
      ) : null}
      {unknown.length > 0 ? (
        <p className={styles.note}>
          {online ? 'بنحمّل' : 'لسه ما عرفناش'} {unknown.join(' و')}
          {online ? '…' : ' (محتاج نت).'}
        </p>
      ) : null}
    </section>
  )
}
