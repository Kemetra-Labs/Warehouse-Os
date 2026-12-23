import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import {
  isMonth,
  monthlyReport,
  moved,
  previousMonth,
  type MonthlyRow,
} from '../../../domain/reports'
import { Bdi } from '../../components/Bdi'
import { downloadMonthly } from '../exportActions'
import { ReportShell } from './ReportShell'
import { signedOrDash, monthLabel, orDash } from './text'
import { ItemName } from '../../components/ItemName'
import { itemLabel } from '../../../domain/itemLabel'
import { SortTh, useSort, type SortColumns } from './sort'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

const SORTS: SortColumns<MonthlyRow> = {
  name: (r) => r.item.nameAr,
  opening: (r) => r.opening,
  received: (r) => r.received,
  issued: (r) => r.issued,
  returned: (r) => r.returned,
  closing: (r) => r.closing,
  price: (r) => r.priceMinor,
  value: (r) => r.valueMinor,
}

/** Every month from the first movement to this one, newest first. */
function monthsSince(first: string, today: string): string[] {
  const out = [today.slice(0, 7)]
  while ((out[out.length - 1] ?? '') > first.slice(0, 7) && out.length < 120)
    out.push(previousMonth(out[out.length - 1] ?? today))
  return out
}

/** كشف الحركة الشهري: what each item started with, what moved, and what it ended with. */
export default function Monthly() {
  const { stored, movements } = useData()
  const today = useCairoToday()
  const [params, setParams] = useSearchParams()
  const asked = params.get('month') ?? ''
  const month = isMonth(asked) ? asked : previousMonth(today)
  const movedOnly = params.get('moved') === '1'

  const months = useMemo(() => {
    const first = movements.reduce((min, m) => (m.businessDate < min ? m.businessDate : min), today)
    return [...new Set([...monthsSince(first, today), month])].sort().reverse()
  }, [movements, today, month])
  const report = useMemo(
    () => monthlyReport({ items: stored.items, movements, month, today }),
    [stored.items, movements, month, today],
  )
  const rows = movedOnly ? report.rows.filter(moved) : report.rows
  const { sorted, head } = useSort(SORTS)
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
          <label className={styles.field}>
            <span>الشهر</span>
            <select value={month} onChange={(e) => set({ month: e.target.value })}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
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
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">م</th>
                <th scope="col">ص</th>
                <th scope="col">الكود</th>
                <SortTh className={styles.nameCol} {...head('name')}>
                  الصنف
                </SortTh>
                <th scope="col">الوحدة</th>
                <SortTh {...head('opening')} numbers>
                  أول المدة
                </SortTh>
                <SortTh {...head('received')} numbers>
                  الوارد
                </SortTh>
                <SortTh {...head('issued')} numbers>
                  المنصرف
                </SortTh>
                <SortTh {...head('returned')} numbers>
                  المرتجع
                </SortTh>
                <th scope="col">التسويات</th>
                <th scope="col">إلغاء مستندات سابقة</th>
                <SortTh {...head('closing')} numbers>
                  آخر المدة
                </SortTh>
                <SortTh className={styles.money} {...head('price')} numbers>
                  السعر
                </SortTh>
                <SortTh className={styles.money} {...head('value')} numbers>
                  القيمة
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {sorted(rows).map((r, i) => (
                <tr key={r.item.code}>
                  <td>{i + 1}</td>
                  <td>{r.item.page}</td>
                  <td>
                    <Bdi>{r.item.code}</Bdi>
                  </td>
                  <td className={styles.nameCol}>{itemLabel(r.item)}</td>
                  <td>{r.item.unit}</td>
                  <td>
                    <Bdi>{r.opening}</Bdi>
                  </td>
                  <td>{orDash(r.received)}</td>
                  <td>{orDash(r.issued)}</td>
                  <td>{orDash(r.returned)}</td>
                  <td>
                    <Bdi>{signedOrDash(r.adjusted)}</Bdi>
                  </td>
                  <td>
                    <Bdi>{signedOrDash(r.cancelledEarlier)}</Bdi>
                  </td>
                  <td className={styles.strong}>
                    <Bdi>{r.closing}</Bdi>
                  </td>
                  <td className={styles.money}>
                    <Bdi>{formatMoney(r.priceMinor)}</Bdi>
                  </td>
                  <td className={styles.money}>
                    <Bdi>{formatMoney(r.valueMinor)}</Bdi>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={5}>
                  الإجمالي{movedOnly ? ' (كل الأصناف)' : ''}
                </th>
                <td>
                  <Bdi>{t.opening}</Bdi>
                </td>
                <td>{orDash(t.received)}</td>
                <td>{orDash(t.issued)}</td>
                <td>{orDash(t.returned)}</td>
                <td>
                  <Bdi>{signedOrDash(t.adjusted)}</Bdi>
                </td>
                <td>
                  <Bdi>{signedOrDash(t.cancelledEarlier)}</Bdi>
                </td>
                <td>
                  <Bdi>{t.closing}</Bdi>
                </td>
                <td />
                <td className={styles.money}>
                  <Bdi>{formatMoney(t.valueMinor)}</Bdi>
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </ReportShell>
  )
}
