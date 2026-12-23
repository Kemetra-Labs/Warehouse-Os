import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { cairoToday } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import { previousMonth } from '../../../domain/reports'
import { shortages, type ShortageRow } from '../../../domain/shortages'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import styles from './Reports.module.css'
import { usePeriod } from './usePeriod'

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

const SORTS: SortColumns<ShortageRow> = {
  name: (r) => r.item.nameAr,
  batches: (r) => r.batches,
  substituted: (r) => r.substituted,
  difference: (r) => r.differenceMinor,
  balance: (r) => r.balance,
}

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
  const { sorted, head } = useSort(SORTS)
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
          <HowCounted onPaper>
            من دفعات الصرف المعتمدة على التطبيق، من غير الملغي. الفرق = سعر البديل ناقص سعر الصنف
            المطلوب يوم الصرف، قبل أي مرتجع. «بسبب نقص» يعني الدفعة مكتوب فيها سبب الصرف والرصيد مش
            مكفي.
          </HowCounted>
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
                <SortTh className={styles.nameCol} {...head('name')}>
                  الصنف اللي نقص
                </SortTh>
                <th scope="col">المقاس</th>
                <SortTh {...head('batches')} numbers>
                  عدد الدفعات
                </SortTh>
                <SortTh {...head('substituted')} numbers>
                  قطع اتصرف بدالها
                </SortTh>
                <th scope="col">البدائل</th>
                <SortTh className={styles.money} {...head('difference')} numbers>
                  فرق السعر
                </SortTh>
                <th scope="col">صرف بسبب نقص</th>
                <SortTh {...head('balance')} numbers>
                  الرصيد دلوقتي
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
                  <td className={styles.strong}>{r.batches}</td>
                  <td>{r.substituted}</td>
                  <td>
                    <Substitutes row={r} />
                  </td>
                  <td className={styles.money}>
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
                <td className={styles.money}>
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
