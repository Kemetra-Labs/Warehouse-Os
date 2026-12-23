import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { countOf } from '../../domain/arabicCount'
import { formatDay } from '../../domain/fieldInput'
import { repeatedDeliveries } from '../../domain/receipt'
import { nameKey } from '../../domain/search'
import { NO_SUPPLIER } from '../../domain/supplierStatement'
import { Bdi } from '../components/Bdi'
import styles from './OpenDrafts.module.css'

/** One delivery posted twice (from two devices offline): its pieces are in the stock twice. */
export function RepeatedDeliveries() {
  const { receipts } = useData()
  const repeated = useMemo(() => repeatedDeliveries(receipts), [receipts])
  if (repeated.length === 0) return null
  return (
    <section
      className={styles.warning}
      aria-labelledby="repeated-deliveries"
      data-testid="repeated-deliveries"
    >
      <h2 id="repeated-deliveries" className={styles.title}>
        إذن متسجّل أكتر من مرة
      </h2>
      <p className={styles.hint}>
        لو دي نفس الطلبية، يبقى الكميات دخلت الرصيد مرتين. افتح الاتنين وقارنهم بالورق، والغي
        الزيادة منهم.
      </p>
      <ul className={styles.list}>
        {repeated.map(({ deliveryNo, receipts: all }) => (
          <li key={all.map((r) => r.id).join()}>
            <span>
              إذن <Bdi>{deliveryNo}</Bdi>:{' '}
            </span>
            {all.map((r, i) => (
              <Link
                key={r.id}
                to={`/receive/${encodeURIComponent(r.id)}`}
                className={styles.inline}
              >
                {i + 1}. {nameKey(r.supplier) ? r.supplier.trim() : NO_SUPPLIER}،{' '}
                {formatDay(r.businessDate)}،{' '}
                {countOf(
                  r.lines.reduce((n, l) => n + l.countedQty, 0),
                  'piece',
                )}
              </Link>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}
