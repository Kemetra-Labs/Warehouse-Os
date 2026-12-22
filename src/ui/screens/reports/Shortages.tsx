import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { cairoToday, isRealDay } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import { previousMonth } from '../../../domain/reports'
import { shortages, type ShortageRow } from '../../../domain/shortages'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

const signed = (minor: number): string => `${minor > 0 ? '+' : ''}${formatMoney(minor)}`

const times = (n: number): string =>
  n === 1 ? 'مرة' : n === 2 ? 'مرتين' : n > 10 ? `${n} مرة` : `${n} مرات`

function Substitutes({ row }: { readonly row: ShortageRow }) {
  return row.substitutes.map((s, i) => (
    <span key={s.itemCode}>
      {i > 0 ? '، ' : ''}
      <Bdi>{s.itemCode}</Bdi> ({s.qty})
    </span>
  ))
}

/** كشف العجز والبدائل: the paper behind a supply request. */
export default function Shortages() {
  const { movements, issueBatches } = useData()
  const { rows: stock } = useLedger()
  const [params, setParams] = useSearchParams()
  const today = cairoToday()
  // From the start of the month before last: long enough to show what keeps running out.
  const usual = `${previousMonth(previousMonth(today))}-01`
  const asked = { from: params.get('from') ?? '', to: params.get('to') ?? '' }
  const start = isRealDay(asked.from) ? asked.from : usual
  const end = isRealDay(asked.to) ? asked.to : today
  // Typed the wrong way round, it is still that period, not an empty one.
  const [from, to] = start <= end ? [start, end] : [end, start]
  const rows = useMemo(
    () => shortages({ rows: stock, movements, issueBatches, from, to }),
    [stock, movements, issueBatches, from, to],
  )
  const pieces = rows.reduce((n, r) => n + r.substituted, 0)
  const difference = rows.reduce((n, r) => n + r.differenceMinor, 0)
  const set = (next: Record<string, string>): void =>
    setParams({ from, to, ...next }, { replace: true })

  return (
    <ReportShell
      title="كشف العجز والبدائل"
      subtitle={`من ${formatDay(from)} لحد ${formatDay(to)}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={rows.length === 0}
      controls={
        <>
          <label className={styles.field}>
            <span>من يوم</span>
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => set({ from: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>لحد يوم</span>
            <input
              type="date"
              value={to}
              max={today}
              onChange={(e) => set({ to: e.target.value })}
            />
          </label>
        </>
      }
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
          <p className={`${styles.explain} ${styles.keep}`}>
            من دفعات الصرف المعتمدة على التطبيق، من غير الملغي. الفرق = سعر البديل ناقص سعر الصنف
            المطلوب يوم الصرف، قبل أي مرتجع. «بسبب نقص» يعني الدفعة مكتوب فيها سبب الصرف والرصيد مش
            مكفي.
          </p>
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
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">م</th>
                <th scope="col">ص</th>
                <th scope="col">الكود</th>
                <th scope="col" className={styles.nameCol}>
                  الصنف اللي نقص
                </th>
                <th scope="col">المقاس</th>
                <th scope="col">عدد الدفعات</th>
                <th scope="col">قطع اتصرف بدالها</th>
                <th scope="col">البدائل</th>
                <th scope="col">فرق السعر</th>
                <th scope="col">صرف بسبب نقص</th>
                <th scope="col">الرصيد دلوقتي</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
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
                    <Bdi>{r.item.size}</Bdi>
                  </td>
                  <td className={styles.strong}>{r.batches}</td>
                  <td>{r.substituted}</td>
                  <td>
                    <Substitutes row={r} />
                  </td>
                  <td>
                    <Bdi>{signed(r.differenceMinor)}</Bdi>
                  </td>
                  <td>{r.belowZero > 0 ? `${times(r.belowZero)}: ${r.reasons.join('، ')}` : ''}</td>
                  <td>
                    <Bdi>{r.balance}</Bdi>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={6}>
                  الإجمالي
                </th>
                <td>{pieces}</td>
                <td />
                <td>
                  <Bdi>{signed(difference)}</Bdi>
                </td>
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </ReportShell>
  )
}
