import { Link } from 'react-router'
import { formatMoney } from '../../../domain/money'
import type { ShortageRow } from '../../../domain/shortages'
import { Bdi } from '../../components/Bdi'
import { SizeText } from '../../components/SizeText'
import styles from './Reports.module.css'
import { SortTh, useSort, type SortColumns } from './sort'

/** What a reader of the paper has to know. */
export const HOW_SHORTAGES =
  'من دفعات الصرف المعتمدة على التطبيق، من غير الملغي. الفرق = سعر البديل ناقص سعر الصنف المطلوب يوم الصرف، قبل أي مرتجع. «بسبب نقص» يعني الدفعة مكتوب فيها سبب الصرف والرصيد مش مكفي.'

export const signed = (minor: number): string => `${minor > 0 ? '+' : ''}${formatMoney(minor)}`

export const times = (n: number): string =>
  n === 1 ? 'مرة' : n === 2 ? 'مرتين' : n > 10 ? `${n} مرة` : `${n} مرات`

export function Substitutes({ row }: { readonly row: ShortageRow }) {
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

/** What was missing and what went out in its place, as a table. */
export function ShortagesTable(props: {
  readonly rows: readonly ShortageRow[]
  /** The day the balance is of, when it is not now. */
  readonly balanceLabel?: string
}) {
  const { rows, balanceLabel = 'الرصيد دلوقتي' } = props
  const { sorted, head } = useSort(SORTS)
  const pieces = rows.reduce((n, r) => n + r.substituted, 0)
  const difference = rows.reduce((n, r) => n + r.differenceMinor, 0)
  return (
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
            {balanceLabel}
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
  )
}
