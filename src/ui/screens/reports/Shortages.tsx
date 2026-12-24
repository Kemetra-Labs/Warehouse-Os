import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { cairoToday } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { previousMonth } from '../../../domain/reports'
import { shortages } from '../../../domain/shortages'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'
import { HOW_SHORTAGES, ShortagesTable, signed, Substitutes, times } from './ShortagesTable'
import { usePeriod } from './usePeriod'

/** كشف العجز والبدائل: the paper behind a supply request. */
export default function Shortages() {
  const { movements, issueBatches } = useData()
  const { rows: stock } = useLedger()
  // From the start of the month before last: long enough to show what keeps running out.
  const { from, to, fields } = usePeriod(`${previousMonth(previousMonth(cairoToday()))}-01`)
  const rows = useMemo(
    () => shortages({ rows: stock, movements, issueBatches, from, to }),
    [stock, movements, issueBatches, from, to],
  )
  const pieces = rows.reduce((n, r) => n + r.substituted, 0)
  const difference = rows.reduce((n, r) => n + r.differenceMinor, 0)

  return (
    <ReportShell
      title="كشف العجز والبدائل"
      subtitle={`من ${formatDay(from)} لحد ${formatDay(to)}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={rows.length === 0}
      controls={fields}
    >
      {rows.length === 0 ? (
        <p className={styles.empty}>
          مفيش صنف نقص في دفعات الصرف المعتمدة على التطبيق في المدة دي. اللي في ملف الإكسيل القديم
          مش محسوب هنا.
        </p>
      ) : (
        <>
          <dl className={styles.totals}>
            <div>
              <dt>أصناف نقصت</dt>
              <dd>{rows.length}</dd>
            </div>
            <div>
              <dt>قطع اتصرف بدالها</dt>
              <dd>{pieces}</dd>
            </div>
            <div className={styles.wideTotal}>
              <dt>فرق سعر البدائل (ج)</dt>
              <dd>
                <Bdi>{signed(difference)}</Bdi>
              </dd>
            </div>
          </dl>
          <HowCounted onPaper>{HOW_SHORTAGES}</HowCounted>
          <ul className={styles.cards} aria-label="العجز والبدائل">
            {rows.map((r) => (
              <li key={r.item.code}>
                <Link to={`/items/${r.item.code}`} className={styles.card}>
                  <span className={styles.cardText}>
                    <b>
                      <ItemName item={r.item} />
                    </b>
                    <small>
                      <Bdi>{r.item.code}</Bdi> · الرصيد دلوقتي <Bdi>{r.balance}</Bdi>
                    </small>
                    {r.substituted > 0 ? (
                      <small>
                        اتصرف بداله {r.substituted}: <Substitutes row={r} />
                      </small>
                    ) : null}
                    {r.belowZero > 0 ? (
                      <small>
                        اتصرف بسبب نقص {times(r.belowZero)}: {r.reasons.join('، ')}
                      </small>
                    ) : null}
                  </span>
                  <span className={styles.ask}>
                    <small>نقص</small>
                    <strong>{times(r.batches)}</strong>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <ShortagesTable rows={rows} />
        </>
      )}
    </ReportShell>
  )
}
