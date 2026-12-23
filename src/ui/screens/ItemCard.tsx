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
import { pricesBeforeReceipts, priceTrail, type PricePoint } from '../../domain/prices'
import { receivedBatches, type ReceivedBatch } from '../../domain/reports'
import { STATUS_LABELS, UNSPECIFIED_BATCH_LABEL } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { ItemPhoto } from './ItemPhoto'
import { ItemHistory } from './ItemHistory'
import { PriceTrail } from './PriceTrail'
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
      <Datum label="الخامة">{orNone(item.material)}</Datum>
      <Datum label="المقاس">{item.size.trim() === '' ? NONE : <Bdi>{item.size}</Bdi>}</Datum>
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
}

/** The item card: data, balance and status, batches with expiry, and the full movement history. */
export function ItemCardView({
  row,
  batches,
  history,
  today,
  coming,
  prices = [],
}: ItemCardViewProps) {
  const { item } = row
  const tone = toneOf(row)
  return (
    <article className={styles.card} aria-labelledby="item-name">
      <nav className={styles.top} aria-label="تنقل">
        <Link to="/items">الأصناف</Link>
        <Link to={`/reports/item/${item.code}`}>كشف حركة</Link>
        <Link to={`/reports/cards?code=${item.code}`}>اطبع كارت الصنف</Link>
      </nav>

      <div className={styles.about}>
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
        <Link to={`/items/${item.code}/edit`} className={styles.action}>
          تعديل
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
    />
  )
}
