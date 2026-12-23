import { Link } from 'react-router'
import { formatDay } from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import { percentChange, type PricePoint } from '../../domain/prices'
import { Bdi } from '../components/Bdi'
import { changeLabel } from './priceLabels'
import styles from './PriceTrail.module.css'

/** Shown before "الأقدم". */
const FIRST = 4

function How({ point }: { readonly point: PricePoint }) {
  if (point.day === null) return <>السعر القديم</>
  if (point.how === 'manual') return <>{formatDay(point.day)} · اتكتب بالإيد</>
  return (
    <>
      {formatDay(point.day)}
      {point.supplier === '' ? '' : ` · ${point.supplier}`}
      {point.receiptId === null ? null : (
        <>
          {' · '}
          <Link
            to={`/receive/${point.receiptId}`}
            aria-label={`استلام يوم ${formatDay(point.day)}`}
          >
            الاستلام
          </Link>
        </>
      )}
    </>
  )
}

interface Row {
  readonly point: PricePoint
  readonly before: PricePoint | undefined
}

function Rows({ rows, label }: { readonly rows: readonly Row[]; readonly label: string }) {
  return (
    <ul className={styles.list} aria-label={label}>
      {rows.map(({ point, before }) => (
        <li key={`${point.day ?? ''} ${point.receiptId ?? point.how} ${point.priceMinor}`}>
          <b>
            <Bdi>{formatMoney(point.priceMinor)}</Bdi>
          </b>
          {before ? (
            <span className={point.priceMinor > before.priceMinor ? styles.up : styles.down}>
              {changeLabel(
                before.priceMinor,
                point.priceMinor,
                percentChange(before.priceMinor, point.priceMinor),
              )}
            </span>
          ) : null}
          <small>
            <How point={point} />
          </small>
        </li>
      ))}
    </ul>
  )
}

/** What the item cost each time its price changed, the newest first. */
export function PriceTrail({ trail }: { readonly trail: readonly PricePoint[] }) {
  if (trail.length === 0 || (trail.length === 1 && trail[0]?.how === 'start'))
    return <p className={styles.empty}>السعر ما اتغيرش من أول التسجيل.</p>
  const rows = trail.map((point, i): Row => ({ point, before: trail[i - 1] })).reverse()
  return (
    <>
      <Rows rows={rows.slice(0, FIRST)} label="تاريخ السعر" />
      {rows.length > FIRST ? (
        <details className={styles.more}>
          <summary>الأسعار الأقدم ({rows.length - FIRST})</summary>
          <Rows rows={rows.slice(FIRST)} label="الأسعار الأقدم" />
        </details>
      ) : null}
      {trail[0]?.how === 'start' ? null : <p className={styles.empty}>السعر قبل كده مش معروف.</p>}
      {trail.some((p) => p.how === 'manual') ? (
        <p className={styles.empty}>الأسعار اللي بتتكتب بالإيد بيتسجّل منها آخر واحد بس.</p>
      ) : null}
    </>
  )
}
