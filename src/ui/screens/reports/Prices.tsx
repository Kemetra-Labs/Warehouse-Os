import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import {
  monthsBefore,
  priceChanges,
  pricesBeforeReceipts,
  type PriceChange,
} from '../../../domain/prices'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { changeLabel, percentLabel } from '../priceLabels'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

const SPANS: readonly number[] = [3, 6, 12, 24]
const USUAL = 12
const spanLabel = (n: number): string => (n <= 10 ? `${n} شهور` : `${n} شهر`)

const from = (r: PriceChange): string => (r.how === 'manual' ? 'اتكتب بالإيد' : r.supplier)

const SORTS: SortColumns<PriceChange> = {
  name: (r) => r.item.nameAr,
  before: (r) => r.before,
  now: (r) => r.now,
  difference: (r) => r.now - r.before,
  percent: (r) => r.percent,
  day: (r) => r.day,
  company: (r) => from(r),
  times: (r) => r.times,
}

/** كشف تغير الأسعار: what costs something else than it did, and who sold it. */
export default function Prices() {
  const { stored, movements, receipts } = useData()
  const [params, setParams] = useSearchParams()
  const today = useCairoToday()
  const asked = Number(params.get('months'))
  const months = SPANS.includes(asked) ? asked : USUAL
  const since = monthsBefore(today, months)
  const rows = priceChanges(stored.items, movements, since, pricesBeforeReceipts(receipts))
  const { sorted, head } = useSort(SORTS)
  const dearer = rows.filter((r) => r.now > r.before).length

  return (
    <ReportShell
      title="كشف تغير الأسعار"
      subtitle={`من ${formatDay(since)} لحد ${formatDay(today)}`}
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
      {rows.length === 0 ? (
        <p className={styles.empty}>مفيش صنف سعره دلوقتي غير سعره قبل المدة دي.</p>
      ) : (
        <>
          <dl className={styles.totals}>
            <div>
              <dt>سعرها زاد</dt>
              <dd>{dearer}</dd>
            </div>
            <div>
              <dt>سعرها نزل</dt>
              <dd>{rows.length - dearer}</dd>
            </div>
          </dl>
          <HowCounted onPaper>
            السعر قبل المدة مقارنة بآخر سعر فيها، من الاستلامات المعتمدة ومن آخر سعر اتكتب بالإيد.
            لو مفيش سعر معروف قبل المدة، المقارنة بأول سعر فيها. اللي زاد ورجع لسعره مش في الكشف،
            واللي اتكتب بالإيد قبل آخر مرة مش متسجّل. الاستلام اللي اتلغى واتصلّح بيتحسب بيوم النسخة
            الجديدة.
          </HowCounted>
          <ul className={styles.cards} aria-label="الأصناف اللي سعرها اتغير">
            {rows.map((r) => (
              <li key={r.item.code}>
                <Link to={`/items/${r.item.code}`} className={styles.card}>
                  <span className={styles.cardText}>
                    <b>
                      <ItemName item={r.item} />
                    </b>
                    <small>
                      <Bdi>{r.item.code}</Bdi>
                      {r.item.active ? '' : ' · موقوف'} · كان <Bdi>{formatMoney(r.before)}</Bdi> ·{' '}
                      {changeLabel(r.before, r.now, r.percent)}
                    </small>
                    <small>
                      {formatDay(r.day)}
                      {from(r) === '' ? '' : ` · ${from(r)}`}
                      {r.times > 1 ? ` · اتغير ${r.times} مرات` : ''}
                    </small>
                  </span>
                  <span className={styles.ask}>
                    <small>بقى</small>
                    <strong>
                      <Bdi>{formatMoney(r.now)}</Bdi>
                    </strong>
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
                <SortTh className={styles.money} {...head('before')} numbers>
                  السعر قبل
                </SortTh>
                <SortTh className={styles.money} {...head('now')} numbers>
                  السعر دلوقتي
                </SortTh>
                <SortTh className={styles.money} {...head('difference')} numbers>
                  الفرق
                </SortTh>
                <SortTh {...head('percent')} numbers>
                  النسبة
                </SortTh>
                <SortTh {...head('day')} numbers>
                  آخر تغيير
                </SortTh>
                <SortTh {...head('company')}>الشركة</SortTh>
                <SortTh {...head('times')} numbers>
                  مرات التغيير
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
                    {r.item.active ? '' : ' (موقوف)'}
                  </td>
                  <td>
                    <SizeText size={r.item.size} />
                  </td>
                  <td className={styles.money}>
                    <Bdi>{formatMoney(r.before)}</Bdi>
                  </td>
                  <td className={`${styles.strong} ${styles.money}`}>
                    <Bdi>{formatMoney(r.now)}</Bdi>
                  </td>
                  <td className={styles.money}>{changeLabel(r.before, r.now, null)}</td>
                  <td>{percentLabel(r.percent)}</td>
                  <td>{formatDay(r.day)}</td>
                  <td>{from(r)}</td>
                  <td>{r.times}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </ReportShell>
  )
}
