import { countOf } from '../../../domain/arabicCount'
import type { ReceiptRow } from '../../../domain/entry'
import { formatDay } from '../../../domain/fieldInput'
import type { Shortage } from '../../../domain/missing'
import { formatMoney } from '../../../domain/money'
import type { RepeatedDelivery } from '../../../domain/receipt'
import { NO_SUPPLIER } from '../../../domain/supplierStatement'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { SizeText } from '../../components/SizeText'
import styles from './Missing.module.css'
import report from './Reports.module.css'
import { paperNo } from '../../../domain/itemLabel'

export const papersOf = (s: { readonly deliveryNo: string; readonly invoiceNo: string }): string =>
  `إذن ${paperNo(s.deliveryNo)} · فاتورة ${paperNo(s.invoiceNo)}`

/** Why the claim may not be final yet, on the screen and on the paper. */
export function ClaimNotices(props: {
  /** What was settled before has not arrived. */
  readonly unknown: boolean
  readonly twice: readonly RepeatedDelivery<ReceiptRow>[]
  readonly oversettled: boolean
}) {
  const { unknown, twice, oversettled } = props
  return (
    <>
      {unknown ? (
        <p className={`${report.notice} ${report.keep}`}>
          لسه ما عرفناش اللي اتقفل قبل كده (محتاج نت)، فممكن يكون في ناقص هنا اتقفل خلاص.
        </p>
      ) : null}
      {twice.length > 0 ? (
        <p className={`${report.notice} ${report.keep}`}>
          الكشف مش نهائي: إذن متسجّل أكتر من مرة، فالناقص بتاعه ممكن يكون محسوب مرتين (
          {twice.map((d, i) => (
            <span key={d.receipts.map((r) => r.id).join()}>
              {i > 0 ? '، ' : ''}
              إذن <Bdi>{d.deliveryNo}</Bdi>
            </span>
          ))}
          ). الغي الزيادة من الصفحة الرئيسية قبل ما حد يوقّع.
        </p>
      ) : null}
      {oversettled ? (
        <p className={`${report.notice} ${report.keep}`}>
          الكشف مش نهائي: في تقفيل متسجّل زيادة عن اللي حصل (غالباً من جهازين). راجع «اتقفل» وامسح
          الزيادة.
        </p>
      ) : null}
    </>
  )
}

/** How much is still owed, in a sentence. */
export function ClaimTotal({ rows }: { readonly rows: readonly Shortage[] }) {
  const value = rows.reduce((n, s) => n + s.remainingMinor, 0)
  const pieces = rows.reduce((n, s) => n + s.remaining, 0)
  return (
    <p className={`${report.explain} ${report.keep}`}>
      لسه ناقص {countOf(pieces, 'piece')}، قيمتها <Bdi>{formatMoney(value)}</Bdi> ج بسعر الفاتورة.
    </p>
  )
}

/** The claim as it prints: what is still owed, line by line. */
export function Claim(props: {
  readonly rows: readonly Shortage[]
  readonly itemsByCode: ReadonlyMap<string, Item>
  readonly company: boolean
}) {
  const { rows, itemsByCode, company } = props
  return (
    <table className={`${report.table} ${styles.paper}`} aria-label="الناقص المطلوب">
      <thead>
        <tr>
          <th scope="col">م</th>
          {company ? null : <th scope="col">الشركة</th>}
          <th scope="col">الكود</th>
          <th scope="col" className={report.nameCol}>
            الصنف
          </th>
          <th scope="col">الإذن والفاتورة</th>
          <th scope="col">التاريخ</th>
          <th scope="col">الناقص</th>
          <th scope="col">الباقي</th>
          <th scope="col">قيمة الباقي (ج)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s, i) => (
          <tr key={s.key}>
            <td>{i + 1}</td>
            {company ? null : <td>{s.supplier || NO_SUPPLIER}</td>}
            <td>
              <Bdi>{s.itemCode}</Bdi>
            </td>
            <td className={report.nameCol}>
              {itemsByCode.get(s.itemCode)?.nameAr ?? s.itemCode}
              {itemsByCode.get(s.itemCode)?.size ? (
                <>
                  {' '}
                  · <SizeText size={itemsByCode.get(s.itemCode)?.size ?? ''} />
                </>
              ) : null}
            </td>
            <td>{papersOf(s)}</td>
            <td>{formatDay(s.day)}</td>
            <td>{s.short}</td>
            <td className={report.strong}>{s.remaining}</td>
            <td className={report.strong}>{formatMoney(s.remainingMinor)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={company ? 6 : 7}>
            الإجمالي
          </th>
          <td>{rows.reduce((n, s) => n + s.remaining, 0)}</td>
          <td>{formatMoney(rows.reduce((n, s) => n + s.remainingMinor, 0))}</td>
        </tr>
      </tfoot>
    </table>
  )
}
