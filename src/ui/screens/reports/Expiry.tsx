import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { countOf } from '../../../domain/arabicCount'
import { formatDay, formatExpiry } from '../../../domain/fieldInput'
import {
  EXPIRY_LATER_DAYS,
  EXPIRY_SOON_DAYS,
  expiryAlerts,
  type ExpiryAlert,
  type ExpiryLevel,
} from '../../../domain/reports'
import { Bdi } from '../../components/Bdi'
import { Button } from '../../components/Button'
import { ReportShell } from './ReportShell'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

const GROUPS: readonly { readonly level: ExpiryLevel; readonly title: string }[] = [
  { level: 'expired', title: 'عدّى تاريخها' },
  { level: 'soon', title: `خلال ${EXPIRY_SOON_DAYS} يوم` },
  { level: 'later', title: `خلال ${EXPIRY_LATER_DAYS} يوم` },
]

const keyOf = (a: ExpiryAlert): string => `${a.itemCode}|${a.batchNo ?? ''}|${a.expiry ?? ''}`

/** The same list on a laptop and on paper: one table, a heading row for each group. */
function ExpiryTable({ alerts }: { readonly alerts: readonly ExpiryAlert[] }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col" className={styles.whole}>
            ص
          </th>
          <th scope="col" className={styles.whole}>
            الكود
          </th>
          <th scope="col" className={styles.nameCol}>
            الصنف
          </th>
          <th scope="col" className={styles.whole}>
            المقاس
          </th>
          <th scope="col" className={styles.whole}>
            التشغيلة
          </th>
          <th scope="col" className={styles.whole}>
            الصلاحية
          </th>
          <th scope="col" className={styles.whole}>
            اتستلم
          </th>
          <th scope="col" className={styles.whole}>
            يوم
          </th>
          <th scope="col" className={styles.whole}>
            بالكتير
          </th>
        </tr>
      </thead>
      {GROUPS.map(({ level, title }) => {
        const group = alerts.filter((a) => a.level === level)
        if (group.length === 0) return null
        return (
          <tbody key={level}>
            <tr>
              <th scope="rowgroup" colSpan={9} className={styles.nameCol}>
                <span className={styles.h2} data-level={level}>
                  {title} <b>{group.length}</b>
                </span>
              </th>
            </tr>
            {group.map((a) => (
              <tr key={keyOf(a)}>
                <td>{a.item.page}</td>
                <td className={styles.whole}>
                  <Bdi>{a.itemCode}</Bdi>
                </td>
                <td className={styles.nameCol}>
                  <Link to={`/items/${a.itemCode}`}>{a.item.nameAr}</Link>
                </td>
                <td>
                  <SizeText size={a.item.size} />
                </td>
                <td className={styles.breaks}>
                  <Bdi>{a.batchNo ?? '—'}</Bdi>
                </td>
                <td className={`${styles.strong} ${styles.whole}`}>
                  <Bdi>{formatExpiry(a.expiry)}</Bdi>
                </td>
                <td>{a.received}</td>
                <td className={styles.whole}>{formatDay(a.lastReceived)}</td>
                <td className={styles.strong}>{a.atMost}</td>
              </tr>
            ))}
          </tbody>
        )
      })}
    </table>
  )
}

/** الصلاحيات: received batches that are past their date or close to it. */
export default function Expiry() {
  const { movements } = useData()
  const { rows } = useLedger()
  const today = useCairoToday()
  const navigate = useNavigate()
  const alerts = useMemo(() => expiryAlerts(rows, movements, today), [rows, movements, today])
  return (
    <ReportShell
      title="الصلاحيات"
      subtitle="تشغيلات اتستلمت وقربت تنتهي أو انتهت"
      empty={alerts.length === 0}
      signatures={['أمين المخزن']}
      portrait
      controls={
        alerts.length === 0 ? undefined : (
          <Button onClick={() => void navigate('/reports/replacement')}>اطلب استبدالها</Button>
        )
      }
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
      {alerts.length === 0 ? null : (
        <>
          <div className={styles.cards}>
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
                      <li key={keyOf(a)}>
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
                              · اتستلم {countOf(a.received, 'piece')} بتاريخ{' '}
                              {formatDay(a.lastReceived)}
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
          </div>
          <ExpiryTable alerts={alerts} />
        </>
      )}
    </ReportShell>
  )
}
