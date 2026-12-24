import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useOrders } from '../../../data/OrdersProvider'
import { usePastOrders } from '../../../data/PastOrdersProvider'
import { countOf } from '../../../domain/arabicCount'
import { formatDay } from '../../../domain/fieldInput'
import { monthsBefore } from '../../../domain/prices'
import { companyDeliveries, type CompanyDelivery as Row } from '../../../domain/supplierDelivery'
import { useCairoToday } from '../../useCairoToday'
import { inDays } from '../CompanyPrices'
import { USUAL_MONTHS } from '../useCompanyDays'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import styles from './Reports.module.css'

const SPANS: readonly number[] = [3, 6, 12, 24]
const spanLabel = (n: number): string => (n <= 10 ? `${n} شهور` : `${n} شهر`)

const daysText = (days: number | null): string =>
  days === null ? '—' : days <= 0 ? 'نفس اليوم' : countOf(days, 'day')

const shortText = (r: Row): string =>
  r.shortPercent === null
    ? 'مفيش فواتير'
    : r.short === 0
      ? 'مفيش ناقص'
      : `ناقص ${r.short} من ${r.invoiced} (${r.shortPercent}%)`

const SORTS: SortColumns<Row> = {
  name: (r) => r.name,
  arrived: (r) => r.arrived,
  usual: (r) => r.usualDays,
  slowest: (r) => r.slowestDays,
  waiting: (r) => r.waiting,
  waited: (r) => r.waitedDays,
  gaveUp: (r) => r.gaveUp,
  invoiced: (r) => r.invoiced,
  short: (r) => r.short,
  percent: (r) => r.shortPercent,
}

/** التزام الشركات: when to order, and from whom. */
export default function CompanyDelivery() {
  const { items, movements, receipts } = useData()
  const { orders, loaded, denied } = useOrders()
  const { past, loaded: pastLoaded, denied: noPast } = usePastOrders()
  const [params, setParams] = useSearchParams()
  const today = useCairoToday()
  const asked = Number(params.get('months'))
  const months = SPANS.includes(asked) ? asked : USUAL_MONTHS
  const from = monthsBefore(today, months)
  const rows = useMemo(
    () => companyDeliveries({ items, orders, past, movements, receipts, from, today }),
    [items, orders, past, movements, receipts, from, today],
  )
  const { sorted, head } = useSort(SORTS)
  const timed = rows.some((r) => r.usualDays !== null)
  const statement = (r: Row): string =>
    `/reports/companies?${new URLSearchParams({ name: r.name, from, to: today }).toString()}`

  return (
    <ReportShell
      title="التزام الشركات"
      subtitle={`من ${formatDay(from)} لحد ${formatDay(today)}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={rows.length === 0}
      controls={
        <label className={styles.field}>
          <span>في آخر</span>
          <select
            value={months}
            onChange={(e) => setParams({ months: e.target.value }, { replace: true })}
          >
            {SPANS.map((n) => (
              <option key={n} value={n}>
                {spanLabel(n)}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {denied || noPast ? (
        <p className={`${styles.notice} ${styles.keep}`}>
          أيام التوريد هتتحسب كاملة بعد نشر آخر نسخة من البرنامج.
        </p>
      ) : !loaded || !pastLoaded ? (
        <p className={`${styles.notice} ${styles.keep}`}>
          الطلبات لسه ما اتحمّلتش كلها، فأيام التوريد هنا ممكن تكون ناقصة.
        </p>
      ) : rows.length > 0 && !timed ? (
        <p className={styles.notice}>
          لسه مفيش طلب متسجّل ووصل كله، فأيام التوريد مش معروفة. سجّل اللي بتطلبه من{' '}
          <Link to="/reports/reorder">كشف الطلبات</Link>، والأيام هتتحسب لوحدها لما الأصناف توصل.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className={styles.empty}>مفيش طلبات ولا استلامات من شركات في المدة دي.</p>
      ) : (
        <>
          <HowCounted onPaper>
            الأيام من يوم الطلب المتسجّل في كشف الطلبات لحد آخر قطعة وصلت منه، وكل صنف محسوب لوحده.
            «المعتاد» يعني نص الأصناف على الأقل وصلت في المدة دي أو أقل. اللي اتزوّد على طلب لسه في
            الطريق محسوب من يوم الطلب الأول. اللي لسه ما وصلش محسوب على الشركة المكتوبة في كارت
            الصنف. الناقص هو الفرق بين الفاتورة والعدّ يوم الاستلام، حتى لو الشركة كمّلته بعد كده.
          </HowCounted>
          <ul className={styles.cards} aria-label="الشركات">
            {rows.map((r) => (
              <li key={r.key}>
                <Link to={statement(r)} className={styles.card}>
                  <span className={styles.cardText}>
                    <b>{r.name}</b>
                    <small>{shortText(r)}</small>
                    {r.slowestDays !== null ? (
                      <small>
                        وصل {countOf(r.arrived, 'item')} · أبطأ مرة {inDays(r.slowestDays)}
                      </small>
                    ) : null}
                    {r.waitedDays !== null ? (
                      <small>
                        لسه جاي {countOf(r.waiting, 'item')} · أقدمهم{' '}
                        {r.waitedDays <= 0
                          ? 'اتطلب النهارده'
                          : `مستني من ${countOf(r.waitedDays, 'day')}`}
                      </small>
                    ) : null}
                    {r.gaveUp > 0 ? (
                      <small>
                        ما كمّلتش {countOf(r.gaveUp, 'item')} ({countOf(r.gaveUpPieces, 'piece')})
                      </small>
                    ) : null}
                  </span>
                  <span className={styles.ask}>
                    <small>المعتاد</small>
                    <strong>{daysText(r.usualDays)}</strong>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <table className={styles.table} aria-label="الشركات">
            <thead>
              <tr>
                <th scope="col">م</th>
                <SortTh className={styles.nameCol} {...head('name')}>
                  الشركة
                </SortTh>
                <SortTh {...head('usual')} numbers>
                  المعتاد للتوصيل
                </SortTh>
                <SortTh {...head('slowest')} numbers>
                  أبطأ مرة
                </SortTh>
                <SortTh {...head('arrived')} numbers>
                  أصناف وصلت
                </SortTh>
                <SortTh {...head('waiting')} numbers>
                  أصناف لسه جاية
                </SortTh>
                <SortTh {...head('waited')} numbers>
                  أقدمها مستني من
                </SortTh>
                <SortTh {...head('gaveUp')} numbers>
                  أصناف ما كمّلتهاش
                </SortTh>
                <SortTh {...head('invoiced')} numbers>
                  قطع في الفواتير
                </SortTh>
                <SortTh {...head('short')} numbers>
                  قطع ناقصة
                </SortTh>
                <SortTh {...head('percent')} numbers>
                  نسبة الناقص
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {sorted(rows).map((r, i) => (
                <tr key={r.key}>
                  <td>{i + 1}</td>
                  <td className={styles.nameCol}>
                    <Link to={statement(r)}>{r.name}</Link>
                  </td>
                  <td className={styles.strong}>{daysText(r.usualDays)}</td>
                  <td>{daysText(r.slowestDays)}</td>
                  <td>{r.arrived}</td>
                  <td>{r.waiting}</td>
                  <td>
                    {r.waitedDays === null
                      ? ''
                      : r.waitedDays <= 0
                        ? 'النهارده'
                        : daysText(r.waitedDays)}
                  </td>
                  <td>{r.gaveUp}</td>
                  <td>{r.invoiced}</td>
                  <td>{r.short}</td>
                  <td>{r.shortPercent === null ? '—' : `${r.shortPercent}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </ReportShell>
  )
}
