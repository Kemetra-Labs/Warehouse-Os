import { useMemo, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useSettlements } from '../../../data/SettlementsProvider'
import { countOf } from '../../../domain/arabicCount'
import { countSummary, scopeLabel, variance } from '../../../domain/count'
import type { CountRow } from '../../../domain/entry'
import { formatDay } from '../../../domain/fieldInput'
import { itemLabel } from '../../../domain/itemLabel'
import type { Loan } from '../../../domain/loan'
import { formatMoney, lineTotalMinor } from '../../../domain/money'
import { monthEnd, type DailyLine } from '../../../domain/monthEnd'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { useCairoToday } from '../../useCairoToday'
import { COUNT_SIGNATURES, CountTable, recordLines, UNCOUNTED_NOTE } from '../count/CountTable'
import { signed } from '../count/scope'
import { Claim, ClaimNotices, ClaimTotal } from './Claim'
import { HowCounted } from './HowCounted'
import { askedMonth, MonthField } from './MonthField'
import { MonthlyTable } from './MonthlyTable'
import styles from './Reports.module.css'
import { ReportPaper, ReportShell } from './ReportShell'
import { HOW_SHORTAGES, ShortagesTable } from './ShortagesTable'
import { monthLabel } from './text'

type Items = ReadonlyMap<string, Item>

const TWO_SIGN = ['أمين المخزن', 'المراجع']
const keptNote = `${styles.explain} ${styles.keep}`
const SIDE = { lent: 'سلّفناه', borrowed: 'استلفناه' } as const

const nameOf = (items: Items, code: string): string => {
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

/** The short daily counts of the month, one after the other. */
function DailyTable({ of, items }: { readonly of: readonly DailyLine[]; readonly items: Items }) {
  return (
    <table className={styles.table} aria-label="العدّ اليومي">
      <thead>
        <tr>
          <th scope="col">م</th>
          <th scope="col">التاريخ</th>
          <th scope="col">الكود</th>
          <th scope="col" className={styles.nameCol}>
            الصنف
          </th>
          <th scope="col">الدفتر</th>
          <th scope="col">الفعلي</th>
          <th scope="col">الفرق</th>
          <th scope="col">قيمة الفرق</th>
          <th scope="col">السبب</th>
        </tr>
      </thead>
      <tbody>
        {of.map(({ count, line }, i) => (
          <tr key={`${count.id}|${line.itemCode}`}>
            <td>{i + 1}</td>
            <td>
              {formatDay(count.businessDate)}
              {count.status === 'cancelled' ? ' (اتلغى بعد الشهر)' : ''}
            </td>
            <td className={styles.whole}>
              <Bdi>{line.itemCode}</Bdi>
            </td>
            <td className={styles.nameCol}>{nameOf(items, line.itemCode)}</td>
            <td>
              <Bdi>{line.bookQty}</Bdi>
            </td>
            <td>{line.countedQty}</td>
            <td className={styles.strong}>
              <Bdi>{signed(variance(line))}</Bdi>
            </td>
            <td className={styles.money}>
              <Bdi>{formatMoney(variance(line) * line.priceMinor)}</Bdi>
            </td>
            <td>{line.reason}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={7}>
            صافي قيمة الفروق
          </th>
          <td className={styles.money}>
            <Bdi>{formatMoney(countSummary(of.map((d) => d.line)).valueMinor)}</Bdi>
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  )
}

function CountPaper({ count, items }: { readonly count: CountRow; readonly items: Items }) {
  const summary = countSummary(count.lines)
  const cancelled = count.status === 'cancelled'
  return (
    <ReportPaper
      title={cancelled ? 'محضر جرد (ملغي)' : 'محضر جرد'}
      subtitle={`${scopeLabel(count.scope)} · ${formatDay(count.businessDate)} · ${summary.counted} صنف اتعدّ، ${summary.differences} فيهم فرق${cancelled ? ' · اتلغى بعد ما الشهر خلص' : ''}`}
      signatures={COUNT_SIGNATURES}
    >
      <CountTable
        lines={recordLines(count, items)}
        byCode={items}
        valueMinor={summary.valueMinor}
      />
      <p data-tail>{UNCOUNTED_NOTE}</p>
    </ReportPaper>
  )
}

/** One line of the file's list, which is also its first page. */
interface Listed {
  readonly key: string
  readonly title: string
  /** What it holds; null when the month had none, so nothing is printed of it. */
  readonly holds: string | null
  readonly to: string
}

/** ملف آخر الشهر: every paper of the month from one button, each on its own page to be signed. */
export default function MonthEnd() {
  const { stored, items, movements, receipts, issueBatches, counts } = useData()
  const { settlements, loaded, denied } = useSettlements()
  const today = useCairoToday()
  const [params, setParams] = useSearchParams()
  const month = askedMonth(params, today)
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const file = useMemo(
    () =>
      monthEnd({
        items: stored.items,
        movements,
        receipts,
        issueBatches,
        counts,
        settlements,
        month,
        today,
      }),
    [stored.items, movements, receipts, issueBatches, counts, settlements, month, today],
  )
  const { monthly, loans, missing } = file
  const { until } = monthly
  const asOf = `لحد ${formatDay(until)}`
  const running = until === today && until.startsWith(month)
  const over = loans.filter((l) => l.over > 0)
  const pieces = loans.reduce((n, l) => n + l.left, 0)
  const owedMinor = missing.reduce((n, s) => n + s.remainingMinor, 0)

  const papers: readonly Listed[] = [
    {
      key: 'monthly',
      title: 'كشف الحركة الشهري',
      holds:
        monthly.rows.length === 0
          ? null
          : `${countOf(monthly.rows.length, 'item')} · قيمة الرصيد ${formatMoney(monthly.totals.valueMinor)} ج`,
      to: `/reports/monthly?month=${month}`,
    },
    {
      key: 'shortages',
      title: 'كشف العجز والبدائل',
      holds: file.shortages.length === 0 ? null : countOf(file.shortages.length, 'item'),
      to: `/reports/shortages?from=${month}-01&to=${until}`,
    },
    ...file.counts.map((c): Listed => {
      const { counted, differences } = countSummary(c.lines)
      return {
        key: c.id,
        title: `${c.status === 'cancelled' ? 'محضر جرد (ملغي)' : 'محضر جرد'}: ${scopeLabel(c.scope)}`,
        holds: `${formatDay(c.businessDate)} · ${countOf(counted, 'item')}، ${differences} فيهم فرق`,
        to: `/count/${c.id}`,
      }
    }),
    ...(file.counts.length > 0 && file.dailyCounts === 0
      ? []
      : [
          {
            key: 'daily',
            title: file.dailyCounts === 0 ? 'محاضر الجرد' : 'العدّ اليومي',
            holds:
              file.dailyCounts === 0
                ? null
                : `عدد المرات ${file.dailyCounts} · ${countOf(file.daily.length, 'line')}`,
            to: '/count',
          },
        ]),
    {
      key: 'loans',
      title: 'السلف المفتوحة',
      holds:
        loans.length === 0
          ? null
          : `عدد الأذون ${loans.length} · الباقي ${countOf(pieces, 'piece')}`,
      to: '/loans',
    },
    {
      key: 'missing',
      title: 'الناقص من الشركات',
      holds:
        missing.length === 0
          ? null
          : `${countOf(missing.length, 'line')} · قيمته ${formatMoney(owedMinor)} ج`,
      to: '/reports/missing',
    },
  ]
  const holds = (p: Listed): ReactNode => p.holds ?? 'مفيش في الشهر ده'

  return (
    <>
      <ReportShell
        title="ملف آخر الشهر"
        subtitle={`${monthLabel(month)}${running ? ` · ${asOf}` : ''}`}
        printLabel="اطبع الملف كله"
        empty={papers.every((p) => p.holds === null)}
        controls={
          <MonthField
            month={month}
            today={today}
            movements={movements}
            onChange={(m) => setParams({ month: m }, { replace: true })}
          />
        }
      >
        {running ? <p className={styles.notice}>الشهر لسه ما خلصش، فالملف ده {asOf} بس.</p> : null}
        {file.drafts > 0 ? (
          <p className={styles.notice}>
            لسه فيه مستندات من الشهر ده ما اتعتمدتش ({file.drafts})، فهي مش في الملف. لو خلصت،
            اعتمدها من <Link to="/">الصفحة الرئيسية</Link> قبل ما تطبع.
          </p>
        ) : null}
        {monthly.postedLate > 0 ? (
          <p className={styles.notice}>
            {monthly.postedLate} حركة بتاريخ الشهر ده أو قبله اتسجلت بعد ما خلص. لو الملف اتطبع قبل
            كده، اطبعه تاني.
          </p>
        ) : null}
        {file.settledTwice.length > 0 ? (
          <p className={styles.notice}>
            فرق الأصناف دي اتحسب مرتين في جردين:{' '}
            {file.settledTwice.map((code) => nameOf(byCode, code)).join('، ')}. اعمل{' '}
            <Link to="/count">جرد جديد</Link> ليهم عشان رصيدهم يتظبط.
          </p>
        ) : null}
        <HowCounted>
          كل ورقة في صفحة لوحدها بتوقيعاتها. السلف والناقص زي ما كانوا آخر يوم في الشهر، حتى لو
          اتقفلوا بعده.
        </HowCounted>
        <ul className={styles.cards} aria-label="ورق الملف">
          {papers.map((p) => (
            <li key={p.key}>
              <Link to={p.to} className={styles.card}>
                <span className={styles.cardText}>
                  <b>{p.title}</b>
                  <small>{holds(p)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <table className={styles.table} aria-label="محتويات الملف">
          <thead>
            <tr>
              <th scope="col">م</th>
              <th scope="col" className={styles.nameCol}>
                الورقة
              </th>
              <th scope="col">فيها إيه</th>
            </tr>
          </thead>
          <tbody>
            {papers.map((p, i) => (
              <tr key={p.key}>
                <td>{i + 1}</td>
                <td className={styles.nameCol}>
                  <Link to={p.to}>{p.title}</Link>
                </td>
                <td>{holds(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ClaimNotices
          unknown={!loaded && !denied && missing.length > 0}
          twice={file.twice}
          oversettled={file.oversettled}
        />
      </ReportShell>

      {monthly.rows.length > 0 ? (
        <ReportPaper
          title="كشف الحركة الشهري"
          subtitle={`${monthLabel(month)}${running ? ` · ${asOf}` : ''}`}
          signatures={['أمين المخزن', 'المراجع', 'مدير المستشفى']}
        >
          <MonthlyTable report={monthly} rows={monthly.rows} />
        </ReportPaper>
      ) : null}
      {file.shortages.length > 0 ? (
        <ReportPaper
          title="كشف العجز والبدائل"
          subtitle={`من ${formatDay(`${month}-01`)} ${asOf}`}
          signatures={TWO_SIGN}
        >
          <p className={keptNote}>{HOW_SHORTAGES}</p>
          <ShortagesTable rows={file.shortages} balanceLabel="رصيد آخر المدة" />
        </ReportPaper>
      ) : null}
      {file.counts.map((c) => (
        <CountPaper key={c.id} count={c} items={byCode} />
      ))}
      {file.daily.length > 0 ? (
        <ReportPaper
          title="العدّ اليومي"
          subtitle={`${monthLabel(month)} · عدد المرات ${file.dailyCounts}`}
          signatures={TWO_SIGN}
        >
          <DailyTable of={file.daily} items={byCode} />
        </ReportPaper>
      ) : null}
      {loans.length > 0 ? (
        <ReportPaper title="السلف المفتوحة مع المستشفيات" subtitle={asOf} signatures={TWO_SIGN}>
          {over.length > 0 ? (
            <p className={`${styles.notice} ${styles.keep}`}>
              الكشف مش نهائي: متسجّل رجوع زيادة:{' '}
              {over
                .map((l) => `${countOf(l.over, 'piece')} في إذن ${l.number} (${l.hospital})`)
                .join('، ')}
              . راجعه من «السلف مع المستشفيات».
            </p>
          ) : null}
          <LoansTable loans={loans} items={byCode} />
        </ReportPaper>
      ) : null}
      {missing.length > 0 ? (
        <ReportPaper
          title="الناقص من الشركات"
          subtitle={`كل الشركات · ${asOf}`}
          signatures={TWO_SIGN}
        >
          <ClaimNotices
            unknown={!loaded && !denied}
            twice={file.twice}
            oversettled={file.oversettled}
          />
          <ClaimTotal rows={missing} />
          <Claim rows={missing} itemsByCode={byCode} company={false} />
        </ReportPaper>
      ) : null}
    </>
  )
}
