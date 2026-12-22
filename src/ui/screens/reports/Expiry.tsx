import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { cairoToday } from '../../../domain/dates'
import { formatDay, formatExpiry } from '../../../domain/fieldInput'
import {
  EXPIRY_LATER_DAYS,
  EXPIRY_SOON_DAYS,
  expiryAlerts,
  type ExpiryLevel,
} from '../../../domain/reports'
import { Bdi } from '../../components/Bdi'
import { ReportShell } from './ReportShell'
import { ItemName } from '../../components/ItemName'
import styles from './Reports.module.css'

const GROUPS: readonly { readonly level: ExpiryLevel; readonly title: string }[] = [
  { level: 'expired', title: 'عدّى تاريخها' },
  { level: 'soon', title: `خلال ${EXPIRY_SOON_DAYS} يوم` },
  { level: 'later', title: `خلال ${EXPIRY_LATER_DAYS} يوم` },
]

/** الصلاحيات: received batches that are past their date or close to it. */
export default function Expiry() {
  const { movements } = useData()
  const { rows } = useLedger()
  const today = cairoToday()
  const alerts = useMemo(() => expiryAlerts(rows, movements, today), [rows, movements, today])
  return (
    <ReportShell
      title="الصلاحيات"
      subtitle="تشغيلات اتستلمت وقربت تنتهي أو انتهت"
      empty={alerts.length === 0}
      signatures={['أمين المخزن']}
      portrait
    >
      {alerts.length === 0 ? (
        <p className={styles.empty}>
          مفيش تشغيلات منتهية أو قربت خلال {EXPIRY_LATER_DAYS} يوم من الأصناف اللي ليها رصيد.
        </p>
      ) : (
        <p className={styles.explain}>
          الصرف مش بيسجّل التشغيلة، فالعدد هو أقصى حاجة ممكن تكون لسه موجودة. بص على الرف واتأكد.
        </p>
      )}
      {GROUPS.map(({ level, title }) => {
        const group = alerts.filter((a) => a.level === level)
        if (group.length === 0) return null
        return (
          <section key={level} className={styles.group} aria-labelledby={`expiry-${level}`}>
            <h2 id={`expiry-${level}`} className={styles.h2} data-level={level}>
              {title} <b>{group.length}</b>
            </h2>
            <ul className={styles.plain}>
              {group.map((a) => (
                <li key={`${a.itemCode}|${a.batchNo ?? ''}|${a.expiry ?? ''}`}>
                  <Link to={`/items/${a.itemCode}`} className={styles.card}>
                    <span className={styles.cardText}>
                      <b>
                        <ItemName item={a.item} />
                      </b>
                      <small>
                        <Bdi>{a.itemCode}</Bdi>
                        {a.batchNo === null ? null : (
                          <>
                            {' '}
                            · تشغيلة <Bdi>{a.batchNo}</Bdi>
                          </>
                        )}{' '}
                        · اتستلم {a.received} يوم {formatDay(a.lastReceived)}
                      </small>
                    </span>
                    <span className={styles.ask}>
                      <small>بالكتير {a.atMost}</small>
                      <strong>
                        <Bdi>{formatExpiry(a.expiry)}</Bdi>
                      </strong>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </ReportShell>
  )
}
