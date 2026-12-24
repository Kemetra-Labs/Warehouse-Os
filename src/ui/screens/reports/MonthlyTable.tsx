import { formatMoney } from '../../../domain/money'
import { itemLabel } from '../../../domain/itemLabel'
import type { MonthlyReport, MonthlyRow } from '../../../domain/reports'
import { Bdi } from '../../components/Bdi'
import styles from './Reports.module.css'
import { SortTh, useSort, type SortColumns } from './sort'
import { orDash, signedOrDash } from './text'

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

/** The month's statement as a table. The totals are of every item, whichever rows are shown. */
export function MonthlyTable(props: {
  readonly report: MonthlyReport
  readonly rows: readonly MonthlyRow[]
}) {
  const { report, rows } = props
  const { sorted, head } = useSort(SORTS)
  const t = report.totals
  return (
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
            الإجمالي{rows.length < report.rows.length ? ' (كل الأصناف)' : ''}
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
  )
}
