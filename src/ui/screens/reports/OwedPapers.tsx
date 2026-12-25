import { countOf } from '../../../domain/arabicCount'
import type { AsOf } from '../../../domain/asOf'
import { formatDay } from '../../../domain/fieldInput'
import { itemLabel } from '../../../domain/itemLabel'
import type { Loan } from '../../../domain/loan'
import { formatMoney, lineTotalMinor } from '../../../domain/money'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { Claim, ClaimNotices, ClaimTotal } from './Claim'
import styles from './Reports.module.css'
import { ReportPaper, type Signature } from './ReportShell'

export type Items = ReadonlyMap<string, Item>

const SIDE = { lent: 'سلّفناه', borrowed: 'استلفناه' } as const

export const nameOf = (items: Items, code: string): string => {
  const item = items.get(code)
  return item ? itemLabel(item) : code
}

/** What is still owed of each open loan, item by item. */
function LoansTable({ loans, items }: { readonly loans: readonly Loan[]; readonly items: Items }) {
  const rows = loans.flatMap((loan) =>
    // More came back than went: it has nothing left, and still has to be seen to.
    loan.owed.filter((o) => o.left > 0 || loan.over > 0).map((owed) => ({ loan, owed })),
  )
  // A cancelled loan that something came back on: the notice above says it all.
  if (rows.length === 0) return null
  return (
    <table className={styles.table} aria-label="السلف المفتوحة">
      <thead>
        <tr>
          <th scope="col">م</th>
          <th scope="col">النوع</th>
          <th scope="col">المستشفى</th>
          <th scope="col">الإذن</th>
          <th scope="col">التاريخ</th>
          <th scope="col">الكود</th>
          <th scope="col" className={styles.nameCol}>
            الصنف
          </th>
          <th scope="col">الكمية</th>
          <th scope="col">رجع</th>
          <th scope="col">الباقي</th>
          <th scope="col">قيمة الباقي (ج)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ loan, owed }, i) => (
          <tr key={`${loan.id}|${owed.itemCode}`}>
            <td>{i + 1}</td>
            <td>{SIDE[loan.side]}</td>
            <td>{loan.hospital}</td>
            <td>{loan.number}</td>
            <td className={styles.whole}>{formatDay(loan.day)}</td>
            <td className={styles.whole}>
              <Bdi>{owed.itemCode}</Bdi>
            </td>
            <td className={styles.nameCol}>{nameOf(items, owed.itemCode)}</td>
            <td>{owed.qty}</td>
            <td>{owed.back}</td>
            <td className={styles.strong}>{owed.left}</td>
            <td className={styles.money}>
              <Bdi>{formatMoney(lineTotalMinor(owed.left, owed.priceMinor))}</Bdi>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        {/* What the store is owed and what it owes are never added together. */}
        {(['lent', 'borrowed'] as const).map((side) => {
          const own = rows.filter((r) => r.loan.side === side)
          if (own.length === 0) return null
          return (
            <tr key={side}>
              <th scope="row" colSpan={9}>
                إجمالي اللي {SIDE[side]}
              </th>
              <td>{own.reduce((n, r) => n + r.owed.left, 0)}</td>
              <td className={styles.money}>
                <Bdi>
                  {formatMoney(
                    own.reduce((n, r) => n + lineTotalMinor(r.owed.left, r.owed.priceMinor), 0),
                  )}
                </Bdi>
              </td>
            </tr>
          )
        })}
      </tfoot>
    </table>
  )
}

interface PaperProps {
  readonly items: Items
  /** `لحد 31/10/2026` */
  readonly asOf: string
  readonly signatures: readonly Signature[]
}

/** The open loans on a page of their own. Nothing is printed when there are none. */
export function LoansPaper(props: PaperProps & { readonly loans: readonly Loan[] }) {
  const { loans, items, asOf, signatures } = props
  if (loans.length === 0) return null
  const over = loans.filter((l) => l.over > 0)
  return (
    <ReportPaper title="السلف المفتوحة مع المستشفيات" subtitle={asOf} signatures={signatures}>
      {over.length > 0 ? (
        <p className={`${styles.notice} ${styles.keep}`}>
          الكشف مش نهائي: متسجّل رجوع زيادة:{' '}
          {over
            .map((l) => `${countOf(l.over, 'piece')} في إذن ${l.number} (${l.hospital})`)
            .join('، ')}
          . راجعه من «السلف مع المستشفيات».
        </p>
      ) : null}
      <LoansTable loans={loans} items={items} />
    </ReportPaper>
  )
}

/** What the companies still owe, on a page of its own. Nothing is printed when it is nothing. */
export function MissingPaper(
  props: PaperProps & {
    readonly of: Pick<AsOf, 'missing' | 'twice' | 'oversettled'>
    /** What was settled before has not arrived. */
    readonly unknown: boolean
  },
) {
  const { of, items, asOf, signatures, unknown } = props
  if (of.missing.length === 0) return null
  return (
    <ReportPaper
      title="الناقص من الشركات"
      subtitle={`كل الشركات · ${asOf}`}
      signatures={signatures}
    >
      <ClaimNotices unknown={unknown} twice={of.twice} oversettled={of.oversettled} />
      <ClaimTotal rows={of.missing} />
      <Claim rows={of.missing} itemsByCode={items} company={false} />
    </ReportPaper>
  )
}
