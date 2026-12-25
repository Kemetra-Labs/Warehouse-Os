import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import { monthlyReport, moved } from '../../../domain/reports'
import { Bdi } from '../../components/Bdi'
import { downloadMonthly } from '../exportActions'
import { askedMonth, MonthField } from './MonthField'
import { MonthlyTable } from './MonthlyTable'
import { ReportShell } from './ReportShell'
import { ReportDoubtProvider, useDoubtNow } from './reportDoubt'
import { signedOrDash, monthLabel } from './text'
import { ItemName } from '../../components/ItemName'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

/** كشف الحركة الشهري: what each item started with, what moved, and what it ended with. */
export default function Monthly() {
  return (
    <ReportDoubtProvider value={useDoubtNow()}>
      <MonthlyReport />
    </ReportDoubtProvider>
  )
}

function MonthlyReport() {
  const { stored, movements } = useData()
  const today = useCairoToday()
  const [params, setParams] = useSearchParams()
  const month = askedMonth(params, today)
  const movedOnly = params.get('moved') === '1'

  const report = useMemo(
    () => monthlyReport({ items: stored.items, movements, month, today }),
    [stored.items, movements, month, today],
  )
  const rows = movedOnly ? report.rows.filter(moved) : report.rows
  const running = report.until.slice(0, 7) === month && report.until === today
  const t = report.totals
  const set = (next: Record<string, string>): void =>
    setParams({ month, ...(movedOnly ? { moved: '1' } : {}), ...next }, { replace: true })

  return (
    <ReportShell
      title="كشف الحركة الشهري"
      subtitle={
        <>
          {monthLabel(month)}
          {running ? ` · لحد ${formatDay(report.until)}` : ''}
        </>
      }
      signatures={['أمين المخزن', 'المراجع', 'مدير المستشفى']}
      empty={rows.length === 0}
      onDownload={() => downloadMonthly({ report, rows })}
      controls={
        <>
          <MonthField
            month={month}
            today={today}
            movements={movements}
            onChange={(m) => set({ month: m })}
          />
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={movedOnly}
              onChange={(e) => setParams(e.target.checked ? { month, moved: '1' } : { month })}
            />
            اللي اتحرك بس
          </label>
        </>
      }
    >
      <dl className={styles.totals}>
        <div>
          <dt>أول المدة</dt>
          <dd>{t.opening}</dd>
        </div>
        <div>
          <dt>وارد</dt>
          <dd>{t.received}</dd>
        </div>
        <div>
          <dt>منصرف</dt>
          <dd>{t.issued}</dd>
        </div>
        <div>
          <dt>آخر المدة</dt>
          <dd>{t.closing}</dd>
        </div>
        <div className={styles.wideTotal}>
          <dt>قيمة الرصيد (ج)</dt>
          <dd>{formatMoney(t.valueMinor)}</dd>
        </div>
      </dl>
      {report.postedLate > 0 ? (
        <p className={styles.notice}>
          {report.postedLate} حركة بتاريخ الشهر ده أو قبله اتسجلت بعد ما خلص. لو الكشف اتطبع قبل
          كده، اطبعه تاني.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className={styles.empty}>مفيش حركة في الشهر ده.</p>
      ) : (
        <>
          <ul className={styles.cards} aria-label="كشف الحركة">
            {rows.map((r) => (
              <li key={r.item.code}>
                <Link to={`/items/${r.item.code}`} className={styles.card}>
                  <span className={styles.cardText}>
                    <b>
                      <ItemName item={r.item} />
                    </b>
                    <small>
                      <Bdi>{r.item.code}</Bdi> · أول {r.opening} · وارد {r.received} · منصرف{' '}
                      {r.issued}
                      {r.returned === 0 ? null : ` · مرتجع ${r.returned}`}
                      {r.adjusted + r.cancelledEarlier === 0 ? null : (
                        <>
                          {' '}
                          · تسويات <Bdi>{signedOrDash(r.adjusted + r.cancelledEarlier)}</Bdi>
                        </>
                      )}
                    </small>
                  </span>
                  <strong>
                    <Bdi>{r.closing}</Bdi>
                  </strong>
                </Link>
              </li>
            ))}
          </ul>
          <MonthlyTable report={report} rows={rows} />
        </>
      )}
    </ReportShell>
  )
}
