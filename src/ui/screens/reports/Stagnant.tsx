import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import {
  journalStart,
  monthsBetween,
  stagnantItems,
  type StagnantRow,
} from '../../../domain/stagnant'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

const WAITS: readonly number[] = [3, 6, 12, 24]
const USUAL_WAIT = 6
/** While the journal is too young for the usual one. */
const FIRST_WAIT = 3

const monthsLabel = (n: number): string =>
  n === 1 ? 'شهر' : n === 2 ? 'شهرين' : n <= 10 ? `${n} شهور` : `${n} شهر`

const waited = (r: StagnantRow): string =>
  `${monthsLabel(r.months)}${r.atLeast ? ' على الأقل' : ''}`

const SORTS: SortColumns<StagnantRow> = {
  name: (r) => r.item.nameAr,
  company: (r) => r.supplier,
  received: (r) => r.lastReceived,
  issued: (r) => r.lastIssued,
  waited: (r) => r.months,
  balance: (r) => r.balance,
  value: (r) => r.valueMinor,
}

/** كشف الأصناف الراكدة: what to offer back, lend out, or stop ordering. */
export default function Stagnant() {
  const { movements } = useData()
  const { rows: stock } = useLedger()
  const [params, setParams] = useSearchParams()
  const today = useCairoToday()
  const start = journalStart(movements)
  const recorded = start === null ? 0 : monthsBetween(start, today)
  const asked = Number(params.get('months'))
  const usual = recorded < USUAL_WAIT ? FIRST_WAIT : USUAL_WAIT
  const atLeast = WAITS.includes(asked) ? asked : usual
  const rows = stagnantItems({ rows: stock, movements, today, atLeast })
  const { sorted, head } = useSort(SORTS)
  const pieces = rows.reduce((n, r) => n + r.balance, 0)
  const value = rows.reduce((n, r) => n + r.valueMinor, 0)

  return (
    <ReportShell
      title="كشف الأصناف الراكدة"
      subtitle={`موجودة وما اتصرفش منها من ${monthsLabel(atLeast)} أو أكتر · لحد ${formatDay(today)}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={rows.length === 0}
      controls={
        <label className={styles.field}>
          <span>واقفة من</span>
          <select
            value={atLeast}
            onChange={(e) => setParams({ months: e.target.value }, { replace: true })}
          >
            {WAITS.map((n) => (
              <option key={n} value={n}>
                {monthsLabel(n)} أو أكتر
              </option>
            ))}
          </select>
        </label>
      }
    >
      {rows.length === 0 ? (
        <p className={styles.empty}>
          {start !== null && recorded < atLeast
            ? `الحركة المسجّلة بتبدأ من ${formatDay(start)}، فلسه بدري نعرف إيه اللي واقف من ${monthsLabel(atLeast)}. جرّب مدة أقل.`
            : 'مفيش صنف موجود واقف المدة دي.'}
        </p>
      ) : (
        <>
          <dl className={styles.totals}>
            <div>
              <dt>أصناف راكدة</dt>
              <dd>{rows.length}</dd>
            </div>
            <div>
              <dt>قطع</dt>
              <dd>{pieces}</dd>
            </div>
            <div className={styles.wideTotal}>
              <dt>قيمتها (ج)</dt>
              <dd>
                <Bdi>{formatMoney(value)}</Bdi>
              </dd>
            </div>
          </dl>
          <HowCounted onPaper>
            المدة من آخر صرف، أو من يوم ما الصنف دخل لو ما اتصرفش منه بعدها. «على الأقل» يعني كان
            موجود من قبل ما التسجيل يبدأ{start === null ? '' : ` يوم ${formatDay(start)}`}. الصرف
            اللي رجع كله على دفعته مش محسوب، والمرتجع المكتوب بالإيد ما بيلغيش صرف. القيمة بالسعر
            الحالي.
          </HowCounted>
          <ul className={styles.cards} aria-label="الأصناف الراكدة">
            {rows.map((r) => (
              <li key={r.item.code}>
                <Link to={`/items/${r.item.code}`} className={styles.card}>
                  <span className={styles.cardText}>
                    <b>
                      <ItemName item={r.item} />
                    </b>
                    <small>
                      <Bdi>{r.item.code}</Bdi> · واقف من {waited(r)} ·{' '}
                      <Bdi>{formatMoney(r.valueMinor)}</Bdi> ج
                    </small>
                    <small>
                      {r.lastIssued === null
                        ? 'مفيش صرف مسجّل'
                        : `آخر صرف ${formatDay(r.lastIssued)}`}
                    </small>
                    {(r.lastReceived !== null || r.supplier !== '') && (
                      <small>
                        {[
                          r.lastReceived === null ? '' : `آخر استلام ${formatDay(r.lastReceived)}`,
                          r.supplier,
                        ]
                          .filter((part) => part !== '')
                          .join(' · ')}
                      </small>
                    )}
                  </span>
                  <span className={styles.ask}>
                    <small>الرصيد</small>
                    <strong>{r.balance}</strong>
                  </span>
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
                <th scope="col">المقاس</th>
                <SortTh {...head('company')}>الشركة</SortTh>
                <SortTh {...head('received')} numbers>
                  آخر استلام
                </SortTh>
                <SortTh {...head('issued')} numbers>
                  آخر صرف
                </SortTh>
                <SortTh {...head('waited')} numbers>
                  واقف من
                </SortTh>
                <SortTh {...head('balance')} numbers>
                  الرصيد
                </SortTh>
                <SortTh className={styles.money} {...head('value')} numbers>
                  القيمة (ج)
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
                  <td className={styles.nameCol}>
                    <Link to={`/items/${r.item.code}`}>{r.item.nameAr}</Link>
                  </td>
                  <td>
                    <SizeText size={r.item.size} />
                  </td>
                  <td>{r.supplier}</td>
                  <td>{r.lastReceived === null ? '' : formatDay(r.lastReceived)}</td>
                  <td>{r.lastIssued === null ? 'مفيش' : formatDay(r.lastIssued)}</td>
                  <td>{waited(r)}</td>
                  <td className={styles.strong}>{r.balance}</td>
                  <td className={styles.money}>
                    <Bdi>{formatMoney(r.valueMinor)}</Bdi>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={9}>
                  الإجمالي
                </th>
                <td>{pieces}</td>
                <td className={styles.money}>
                  <Bdi>{formatMoney(value)}</Bdi>
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </ReportShell>
  )
}
