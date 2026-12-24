import { countedLines, variance, type CountedLine } from '../../../domain/count'
import type { CountRow } from '../../../domain/entry'
import { formatMoney } from '../../../domain/money'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import report from '../reports/Reports.module.css'
import { signed } from './scope'

export const COUNT_SIGNATURES = ['أمين المخزن', 'عضو لجنة الجرد', 'رئيس لجنة الجرد']
export const UNCOUNTED_NOTE = 'أي صنف مش مكتوب هنا ما اتعدّش، ورصيده زي ما هو.'

/** What was counted, in the order of the store's pages. */
export const recordLines = (
  count: Pick<CountRow, 'lines'>,
  byCode: ReadonlyMap<string, Item>,
): CountedLine[] =>
  countedLines(count.lines).sort(
    (a, b) =>
      (byCode.get(a.itemCode)?.page ?? 0) - (byCode.get(b.itemCode)?.page ?? 0) ||
      a.itemCode.localeCompare(b.itemCode),
  )

/** The lines of a count's record, and what its differences are worth. */
export function CountTable(props: {
  readonly lines: readonly CountedLine[]
  readonly byCode: ReadonlyMap<string, Item>
  readonly valueMinor: number
}) {
  const { lines, byCode, valueMinor } = props
  return (
    <table className={report.table}>
      <thead>
        <tr>
          <th scope="col">م</th>
          <th scope="col">ص</th>
          <th scope="col">الكود</th>
          <th scope="col" className={report.nameCol}>
            الصنف
          </th>
          <th scope="col">الوحدة</th>
          <th scope="col">الدفتر</th>
          <th scope="col">الفعلي</th>
          <th scope="col">الفرق</th>
          <th scope="col">السعر</th>
          <th scope="col">قيمة الفرق</th>
          <th scope="col">السبب</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => {
          const item = byCode.get(l.itemCode)
          return (
            <tr key={l.itemCode}>
              <td>{i + 1}</td>
              <td>{item?.page}</td>
              <td>
                <Bdi>{l.itemCode}</Bdi>
              </td>
              <td className={report.nameCol}>{item?.nameAr ?? l.itemCode}</td>
              <td>{item?.unit}</td>
              <td>
                <Bdi>{l.bookQty}</Bdi>
              </td>
              <td>{l.countedQty}</td>
              <td className={report.strong}>
                <Bdi>{signed(variance(l))}</Bdi>
              </td>
              <td>
                <Bdi>{formatMoney(l.priceMinor)}</Bdi>
              </td>
              <td>
                <Bdi>{formatMoney(variance(l) * l.priceMinor)}</Bdi>
              </td>
              <td>{l.reason}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={9}>
            صافي قيمة الفروق
          </th>
          <td>
            <Bdi>{formatMoney(valueMinor)}</Bdi>
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  )
}
