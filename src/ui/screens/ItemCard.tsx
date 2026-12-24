import { useEffect, useMemo, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { toMillis } from '../../data/convert'
import type { ItemRow } from '../../data/deriveLedger'
import { useData } from '../../data/DataProvider'
import { useOrders } from '../../data/OrdersProvider'
import { useLedger } from '../../data/useLedger'
import { cairoToday, expiryEndDay } from '../../domain/dates'
import { formatDay, formatExpiry } from '../../domain/fieldInput'
import { buildHistory, type HistoryEntry } from '../../domain/itemHistory'
import { formatMoney } from '../../domain/money'
import { onTheWay, type OnTheWay } from '../../domain/orders'
import {
  companyPrices,
  pricesBeforeReceipts,
  priceTrail,
  type PricePoint,
} from '../../domain/prices'
import { receivedBatches, type ReceivedBatch } from '../../domain/reports'
import { STATUS_LABELS, UNSPECIFIED_BATCH_LABEL } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { usePageBar } from '../components/PageBar'
import { SizeText } from '../components/SizeText'
import { CompanyPrices } from './CompanyPrices'
import { ItemClashes } from './ItemClashes'
import { ItemPhoto } from './ItemPhoto'
import { ItemHistory } from './ItemHistory'
import { PriceTrail } from './PriceTrail'
import { useCompanyDays } from './useCompanyDays'
import styles from './ItemCard.module.css'

const NONE = '—'

function Datum({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className={styles.datum}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

const orNone = (text: string): ReactNode => (text.trim() === '' ? NONE : text)

function reorderNote(row: ItemRow): string {
  if (row.item.reorderManual !== null && row.item.reorderManual > 0) return 'يدوي'
  return row.issued > 0 ? 'محسوب من الصرف' : 'الحد الافتراضي'
}

type Tone = 'short' | 'attn' | 'ok'

/** The balance tile's state: out or below zero is red, reorder is amber, anything else is calm. */
function toneOf(row: ItemRow): Tone {
  if (row.balance <= 0 || row.pendingSettlement) return 'short'
  return row.status === STATUS_LABELS.REORDER ? 'attn' : 'ok'
}

/** What else is done with an item, each one tap from its card. */
const QUICK = [
  {
    label: 'كشف حركة',
    to: (code: string) => `/reports/item/${code}`,
    icon: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  },
  {
    label: 'كارت الرف',
    to: (code: string) => `/reports/cards?code=${code}`,
    icon: 'M3 6h18v12H3zM7 10v4M10 10v4M13 10v4M17 10v4',
  },
  {
    label: 'تعديل البيانات',
    to: (code: string) => `/items/${code}/edit`,
    icon: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  },
]

const GLYPHS: Readonly<Record<Tone, string>> = {
  short: 'M4 4l8 8M12 4l-8 8',
  attn: 'M8 3v6M8 12.5v.5',
  ok: 'M3.5 8.5l3 3 6-7',
}

function MasterData({ row }: { readonly row: ItemRow }) {
  const { item } = row
  return (
    <dl className={styles.data} aria-label="بيانات الصنف">
      <Datum label="الفئة">{item.category}</Datum>
      <Datum label="المكان">
        <bdi>{orNone(item.location ?? '')}</bdi>
      </Datum>
      <Datum label="الخامة">{orNone(item.material)}</Datum>
      <Datum label="المقاس">{item.size.trim() === '' ? NONE : <SizeText size={item.size} />}</Datum>
      <Datum label="الوحدة">{item.unit}</Datum>
      <Datum label="الشركة الموردة">{orNone(item.supplier)}</Datum>
      <Datum label="السعر الحالي">
        <span data-testid="item-price">
          <Bdi>{formatMoney(item.priceMinor)}</Bdi>
        </span>
      </Datum>
      <Datum label="كود الهيئة">
        {item.authorityCode === null ? NONE : <Bdi>{item.authorityCode}</Bdi>}
      </Datum>
      <Datum label="الباركود">
        {item.gtins.length === 0
          ? NONE
          : item.gtins.map((g) => (
              <span key={g} className={styles.gtin}>
                <Bdi>{g}</Bdi>
              </span>
            ))}
      </Datum>
    </dl>
  )
}

interface BatchesProps {
  readonly batches: readonly ReceivedBatch[]
  readonly today: string
}

/** What was received, never what is left: an issue does not say which batch it took. */
function Batches({ batches, today }: BatchesProps) {
  if (batches.length === 0) return <p className={styles.empty}>مفيش تشغيلات متسجلة في الاستلام.</p>
  return (
    <ul className={styles.batches} aria-label="تشغيلات مستلمة">
      {batches.map((b) => {
        const end = b.expiry === null ? null : expiryEndDay(b.expiry)
        const expired = end !== null && end < today
        return (
          <li key={`${b.batchNo ?? ''}|${b.expiry ?? ''}`} className={styles.batch}>
            <span className={styles.batchName}>
              {b.batchNo === null ? UNSPECIFIED_BATCH_LABEL : <Bdi>{b.batchNo}</Bdi>}
            </span>
            <span className={expired ? styles.expired : styles.expiry}>
              {b.expiry === null ? 'من غير صلاحية' : `الصلاحية ${formatExpiry(b.expiry)}`}
              {expired ? ' · منتهية' : ''}
            </span>
            <span className={styles.received}>
              اتستلم <b>{b.received}</b> يوم {formatDay(b.lastReceived)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export interface ItemCardViewProps {
  readonly row: ItemRow
  readonly batches: readonly ReceivedBatch[]
  readonly history: readonly HistoryEntry[]
  /** Today in Cairo, `YYYY-MM-DD`: batches past it read "منتهية". */
  readonly today: string
  /** What was ordered of it and is not here yet. */
  readonly coming?: OnTheWay
  /** Its prices, the oldest first. */
  readonly prices?: readonly PricePoint[]
  /** What each company last asked for it, when more than one did. */
  readonly companies?: ReactNode
  /** What must be settled about it first. */
  readonly notice?: ReactNode
}

/** The item card: data, balance and status, batches with expiry, and the full movement history. */
export function ItemCardView({
  row,
  batches,
  history,
  today,
  coming,
  prices = [],
  companies,
  notice,
}: ItemCardViewProps) {
  const { item } = row
  const tone = toneOf(row)
  usePageBar('كارت الصنف', { to: '/items', label: 'الأصناف' })
  return (
    <article className={styles.card} aria-labelledby="item-name">
      <nav data-page-back className={styles.top} aria-label="تنقل">
        <Link to="/items">الأصناف</Link>
      </nav>
      {notice}

      <div className={styles.about}>
        <div className={styles.lead}>
          <header className={styles.head}>
            <h1 id="item-name" className={styles.name}>
              {item.nameAr}
            </h1>
            {item.nameEn === '' ? null : (
              <p className={styles.english} dir="ltr">
                {item.nameEn}
              </p>
            )}
            <p className={styles.sub}>
              ص <Bdi>{item.page}</Bdi> · <Bdi>{item.code}</Bdi>
              {item.active ? '' : ' · موقوف'}
            </p>
          </header>
          <ItemPhoto code={item.code} name={item.nameAr} />
        </div>

        <section className={`${styles.balance} ${styles[tone]}`} aria-label="الرصيد والحالة">
          <div>
            <span className={styles.label}>الرصيد</span>
            <b className={styles.number} data-testid="item-balance">
              <Bdi>{row.balance}</Bdi>
            </b>
          </div>
          <div className={styles.state}>
            <b>
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d={GLYPHS[tone]} />
              </svg>
              {row.status}
            </b>
            {row.pendingSettlement ? <span>تسوية معلّقة</span> : null}
            {row.pendingSettlement ? (
              <Link to={`/items/${item.code}/adjust`} className={styles.settle}>
                سوّي الرصيد
              </Link>
            ) : null}
            <span>
              حد الطلب <Bdi>{row.reorder}</Bdi> ({reorderNote(row)})
            </span>
            {coming ? (
              <span>
                في الطريق <Bdi>{coming.left}</Bdi>، اتطلب يوم {formatDay(coming.orderedOn)}
              </span>
            ) : null}
          </div>
        </section>

        <nav className={styles.quick} aria-label="ورق الصنف وبياناته">
          {QUICK.map((q) => (
            <Link key={q.label} to={q.to(item.code)}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={q.icon} />
              </svg>
              {q.label}
            </Link>
          ))}
        </nav>

        <MasterData row={row} />

        <section aria-labelledby="batches-title" className={styles.section}>
          <h2 id="batches-title" className={styles.h2}>
            تشغيلات مستلمة
          </h2>
          <Batches batches={batches} today={today} />
        </section>

        <section aria-labelledby="prices-title" className={styles.section}>
          <h2 id="prices-title" className={styles.h2}>
            تاريخ السعر
          </h2>
          <PriceTrail trail={prices} />
        </section>

        {companies ? (
          <section aria-labelledby="companies-title" className={styles.section}>
            <h2 id="companies-title" className={styles.h2}>
              السعر عند كل شركة
            </h2>
            {companies}
          </section>
        ) : null}
      </div>

      <section aria-labelledby="history-title" className={styles.section}>
        <h2 id="history-title" className={styles.h2}>
          الحركات
        </h2>
        <ItemHistory entries={history} />
      </section>

      <div className={styles.actions}>
        <Link to={`/items/${item.code}/adjust`} className={`${styles.action} ${styles.primary}`}>
          مرتجع / تسوية
        </Link>
      </div>
    </article>
  )
}

/**
 * The route `/items/:code`. Opening the card counts as seeing the item, so a "changed since
 * seen" highlight clears here (FR-072), and again if another device posts while it stays open.
 */
export function ItemCard() {
  const { code = '' } = useParams()
  const ledger = useLedger()
  const { movements, stored, receipts } = useData()
  const row = ledger.byCode.get(code)
  const found = row !== undefined
  const lastPostedAt = row?.lastPostedAt ?? null
  const { markItemSeen } = ledger

  useEffect(() => {
    if (found) markItemSeen(code)
  }, [code, found, lastPostedAt, markItemSeen])

  const history = useMemo(() => buildHistory(movements, code, toMillis), [movements, code])
  const batches = useMemo(
    () => receivedBatches(movements).filter((b) => b.itemCode === code),
    [movements, code],
  )

  const prices = useMemo(() => {
    const own = stored.items.find((i) => i.code === code)
    return own
      ? priceTrail(
          own,
          movements.filter((m) => m.itemCode === code),
          pricesBeforeReceipts(receipts),
        )
      : []
  }, [stored.items, movements, receipts, code])

  const usualDays = useCompanyDays()
  const byCompany = useMemo(
    () => companyPrices(movements.filter((m) => m.itemCode === code)).get(code) ?? [],
    [movements, code],
  )
  const { orders } = useOrders()
  const coming = useMemo(
    () =>
      onTheWay(
        orders.filter((o) => o.itemCode === code),
        movements,
      )[0],
    [orders, movements, code],
  )

  if (!row) {
    return (
      <section className={styles.card}>
        <h1 className={styles.name}>الصنف ده مش موجود</h1>
        <p className={styles.empty}>
          مفيش صنف بالكود <Bdi>{code}</Bdi>. <Link to="/items">ارجع لقائمة الأصناف</Link>
        </p>
      </section>
    )
  }
  return (
    <ItemCardView
      row={row}
      batches={batches}
      history={history}
      today={cairoToday()}
      coming={coming}
      prices={prices}
      companies={
        byCompany.length > 1 ? <CompanyPrices prices={byCompany} usualDays={usualDays} /> : null
      }
      notice={<ItemClashes only={code} />}
    />
  )
}
