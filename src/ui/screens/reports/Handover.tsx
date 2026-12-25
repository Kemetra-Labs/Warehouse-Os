import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useSettlements } from '../../../data/SettlementsProvider'
import { countOf } from '../../../domain/arabicCount'
import { scopeLabel, variance } from '../../../domain/count'
import { isRealDay } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import {
  handover,
  HANDOVER_REASONS,
  type Handover as File,
  type HandoverReason,
  type Sum,
} from '../../../domain/handover'
import { itemLabel } from '../../../domain/itemLabel'
import type { Loan, LoanSide } from '../../../domain/loan'
import { formatMoney } from '../../../domain/money'
import { Bdi } from '../../components/Bdi'
import { useCairoToday } from '../../useCairoToday'
import { signed } from '../count/scope'
import { ClaimNotices } from './Claim'
import { HowCounted } from './HowCounted'
import { LoansPaper, MissingPaper, nameOf, type Items } from './OwedPapers'
import styles from './Reports.module.css'
import { ReportPaper, ReportShell, type Signature } from './ReportShell'
import { ReportDoubtProvider, useDoubtNow } from './reportDoubt'
import { isMeant } from './usePeriod'

const keptNote = `${styles.explain} ${styles.keep}`
const keptNotice = `${styles.notice} ${styles.keep}`
/** Room to write a name by hand. */
const BLANK = '.'.repeat(40)

const REASONS: Readonly<
  Record<HandoverReason, { readonly label: string; readonly receiver: string }>
> = {
  leave: { label: 'إجازة', receiver: 'المستلم' },
  transfer: { label: 'نقل', receiver: 'المستلم' },
  committee: { label: 'لجنة جرد', receiver: 'رئيس اللجنة' },
}

const isReason = (text: string): text is HandoverReason =>
  (HANDOVER_REASONS as readonly string[]).includes(text)

function signaturesOf(reason: HandoverReason, from: string, to: string): readonly Signature[] {
  const receiver = { role: REASONS[reason].receiver, name: to }
  return reason === 'committee'
    ? [
        { role: 'أمين المخزن', name: from },
        receiver,
        'عضو اللجنة الأول',
        'عضو اللجنة التاني',
        'مدير المستشفى',
      ]
    : [{ role: 'المسلّم (أمين المخزن)', name: from }, receiver, 'المراجع', 'مدير المستشفى']
}

/** What is signed for, above the signatures of the first page. */
function declaration(reason: HandoverReason, from: string, to: string): string {
  const giver = from || BLANK
  const taker = to || BLANK
  const except = 'إلا المكتوب في خانة الملاحظات'
  return reason === 'committee'
    ? `راجعت اللجنة برئاسة ${taker} العهدة المكتوبة في الورق المرفق، في حضور أمين المخزن ${giver}، ${except}.`
    : `سلّم ${giver} العهدة المكتوبة في الورق المرفق إلى ${taker}، واستلمها بعد العدّ والمراجعة، ${except}.`
}

/** Every item with its balance, and room for what the one who takes it over counts. */
function BalancesTable({ file }: { readonly file: File }) {
  return (
    <table className={styles.table} aria-label="الأرصدة">
      <thead>
        <tr>
          <th scope="col">م</th>
          <th scope="col">ص</th>
          <th scope="col">الكود</th>
          <th scope="col" className={styles.nameCol}>
            الصنف
          </th>
          <th scope="col">الوحدة</th>
          <th scope="col">الرصيد</th>
          <th scope="col" className={styles.money}>
            السعر
          </th>
          <th scope="col" className={styles.money}>
            القيمة (ج)
          </th>
          <th scope="col">آخر عدّ</th>
          <th scope="col" className={styles.blankCol}>
            الفعلي
          </th>
          <th scope="col" className={styles.blankCol}>
            ملاحظات
          </th>
        </tr>
      </thead>
      <tbody>
        {file.held.map((h, i) => (
          <tr key={h.item.code}>
            <td>{i + 1}</td>
            <td>{h.item.page}</td>
            <td className={styles.whole}>
              <Bdi>{h.item.code}</Bdi>
            </td>
            <td className={styles.nameCol}>{itemLabel(h.item)}</td>
            <td>{h.item.unit}</td>
            <td className={styles.strong}>
              <Bdi>{h.balance}</Bdi>
            </td>
            <td className={styles.money}>
              <Bdi>{formatMoney(h.priceMinor)}</Bdi>
            </td>
            <td className={styles.money}>
              <Bdi>{formatMoney(h.valueMinor)}</Bdi>
            </td>
            <td className={styles.whole}>{h.countedOn === null ? '—' : formatDay(h.countedOn)}</td>
            <td />
            <td />
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={5}>
            الإجمالي
          </th>
          <td>
            <Bdi>{file.pieces}</Bdi>
          </td>
          <td />
          <td className={styles.money}>
            <Bdi>{formatMoney(file.valueMinor)}</Bdi>
          </td>
          <td />
          <td />
          <td />
        </tr>
      </tfoot>
    </table>
  )
}

function DifferencesTable({ file, items }: { readonly file: File; readonly items: Items }) {
  // Pieces missing of one item are never paid for by too many of another.
  const totals: readonly (readonly [string, Sum, 1 | -1])[] = [
    ['إجمالي العجز', file.shortage, -1],
    ['إجمالي الزيادة', file.surplus, 1],
  ]
  return (
    <table className={styles.table} aria-label="فروق الجرد">
      <thead>
        <tr>
          <th scope="col">م</th>
          <th scope="col">التاريخ</th>
          <th scope="col">الجرد</th>
          <th scope="col">الكود</th>
          <th scope="col" className={styles.nameCol}>
            الصنف
          </th>
          <th scope="col">الدفتر</th>
          <th scope="col">الفعلي</th>
          <th scope="col">الفرق</th>
          <th scope="col">قيمة الفرق (ج)</th>
          <th scope="col">السبب</th>
        </tr>
      </thead>
      <tbody>
        {file.differences.map(({ count, line }, i) => (
          <tr key={`${count.id}|${line.itemCode}`}>
            <td>{i + 1}</td>
            <td className={styles.whole}>{formatDay(count.businessDate)}</td>
            <td>
              {scopeLabel(count.scope)}
              {count.status === 'cancelled' ? ' (اتلغى بعد كده)' : ''}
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
        {totals.map(([label, sum, sign]) =>
          sum.pieces === 0 ? null : (
            <tr key={label}>
              <th scope="row" colSpan={7}>
                {label}
              </th>
              <td>
                <Bdi>{signed(sign * sum.pieces)}</Bdi>
              </td>
              <td className={styles.money}>
                <Bdi>{formatMoney(sign * sum.minor)}</Bdi>
              </td>
              <td />
            </tr>
          ),
        )}
      </tfoot>
    </table>
  )
}

/** One line of the first page: a paper of the file, or that there is nothing to write in it. */
interface Listed {
  readonly title: string
  readonly holds: string
  /** Null where there is no paper behind the line. */
  readonly minor: number | null
  readonly to: string
}

function loansLine(loans: readonly Loan[], side: LoanSide): Listed {
  const own = loans.filter((l) => l.side === side)
  const pieces = own.reduce((n, l) => n + l.left, 0)
  return {
    title: side === 'lent' ? 'سلف لينا عند مستشفيات' : 'سلف علينا لمستشفيات',
    holds: own.length === 0 ? 'مفيش' : `عدد الأذون ${own.length} · ${countOf(pieces, 'piece')}`,
    minor: own.length === 0 ? null : own.reduce((n, l) => n + l.leftMinor, 0),
    to: '/loans',
  }
}

function linesOf(file: File, day: string): readonly Listed[] {
  const missingPieces = file.missing.reduce((n, s) => n + s.remaining, 0)
  const differences: readonly Listed[] =
    file.differences.length === 0
      ? [
          {
            title: 'فروق الجرد',
            holds: file.counts === 0 ? 'مفيش جرد متسجّل' : 'مفيش فروق في اللي اتعدّ',
            minor: null,
            to: '/count',
          },
        ]
      : (
          [
            ['عجز في الجرد', file.shortage],
            ['زيادة في الجرد', file.surplus],
          ] as const
        ).map(([title, sum]) => ({
          title,
          holds: sum.pieces === 0 ? 'مفيش' : countOf(sum.pieces, 'piece'),
          minor: sum.pieces === 0 ? null : sum.minor,
          to: '/count',
        }))
  return [
    {
      title: 'الأرصدة في المخزن',
      holds: `${countOf(file.held.filter((h) => h.balance !== 0).length, 'item')} برصيد`,
      minor: file.valueMinor,
      to: `/reports/monthly?month=${day.slice(0, 7)}`,
    },
    ...differences,
    loansLine(file.loans, 'lent'),
    loansLine(file.loans, 'borrowed'),
    {
      title: 'الناقص المستحق على الشركات',
      holds: file.missing.length === 0 ? 'مفيش' : countOf(missingPieces, 'piece'),
      minor:
        file.missing.length === 0 ? null : file.missing.reduce((n, s) => n + s.remainingMinor, 0),
      to: '/reports/missing',
    },
  ]
}

/** The file's first page: each thing handed over, what it holds and what it is worth. */
function Summary({ lines }: { readonly lines: readonly Listed[] }) {
  const money = (l: Listed): string => (l.minor === null ? '—' : formatMoney(l.minor))
  return (
    <>
      <ul className={styles.cards} aria-label="ملخص العهدة">
        {lines.map((l) => (
          <li key={l.title}>
            <Link to={l.to} className={styles.card}>
              <span className={styles.cardText}>
                <b>{l.title}</b>
                <small>
                  {l.holds}
                  {l.minor === null ? null : (
                    <>
                      {' '}
                      · <Bdi>{money(l)}</Bdi> ج
                    </>
                  )}
                </small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <table className={styles.table} aria-label="ملخص العهدة">
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col" className={styles.nameCol}>
              البند
            </th>
            <th scope="col">فيه إيه</th>
            <th scope="col" className={styles.money}>
              القيمة (ج)
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.title}>
              <td>{i + 1}</td>
              <td className={styles.nameCol}>
                <Link to={l.to}>{l.title}</Link>
              </td>
              <td>{l.holds}</td>
              <td className={styles.money}>
                <Bdi>{money(l)}</Bdi>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** What makes the figures not final: read on the paper as well, before anyone signs. */
function Warnings({ file, items }: { readonly file: File; readonly items: Items }) {
  const below = file.held.filter((h) => h.balance < 0)
  const unpriced = file.held.filter((h) => h.balance !== 0 && h.priceMinor === 0)
  const over = file.loans.filter((l) => l.over > 0)
  return (
    <>
      {file.repeated.length > 0 ? (
        <p className={keptNotice}>
          المحضر مش نهائي: إذن متسجّل أكتر من مرة، فالرصيد وقيمته والناقص ممكن يكونوا محسوبين مرتين
          (
          {file.repeated.map((d, i) => (
            <span key={d.receipts.map((r) => r.id).join()}>
              {i > 0 ? '، ' : ''}
              إذن <Bdi>{d.deliveryNo}</Bdi>
            </span>
          ))}
          ). الغي الزيادة قبل ما حد يوقّع.
        </p>
      ) : null}
      {over.length > 0 ? (
        <p className={keptNotice}>
          المحضر مش نهائي: متسجّل رجوع زيادة عن السلفة (إذن {over.map((l) => l.number).join('، ')}).
          راجعه من «السلف مع المستشفيات».
        </p>
      ) : null}
      {below.length > 0 ? (
        <p className={keptNotice}>
          رصيد بالسالب في {countOf(below.length, 'item')} (
          {below.map((h) => itemLabel(h.item)).join('، ')}
          )، وقيمته مطروحة من الإجمالي. راجعه قبل التوقيع.
        </p>
      ) : null}
      {unpriced.length > 0 ? (
        <p className={keptNotice}>
          أصناف ليها رصيد وسعرها صفر ({unpriced.length})، فقيمتها مش في الإجمالي.
        </p>
      ) : null}
      {file.uncounted > 0 ? (
        <p className={keptNotice}>
          {file.countedFrom === null
            ? 'مفيش جرد للمخزن كله متسجّل على البرنامج، وأصناف ليها رصيد ما اتعدّتش'
            : `آخر جرد على المخزن كله كان يوم ${formatDay(file.countedFrom)}، وأصناف ليها رصيد ما اتعدّتش فيه ولا بعده`}{' '}
          ({file.uncounted}). رصيدها من الدفتر بس.
        </p>
      ) : null}
      {file.settledTwice.length > 0 ? (
        <p className={keptNotice}>
          فرق الأصناف دي اتحسب مرتين في جردين، فرصيدها مش مظبوط:{' '}
          {file.settledTwice.map((code) => nameOf(items, code)).join('، ')}. لازم تتعدّ تاني.
        </p>
      ) : null}
    </>
  )
}

/** محضر تسليم وتسلّم العهدة: one file to print and sign when the store changes hands or is counted. */
export default function Handover() {
  return (
    <ReportDoubtProvider value={useDoubtNow()}>
      <HandoverReport />
    </ReportDoubtProvider>
  )
}

function HandoverReport() {
  const { stored, items, movements, receipts, issueBatches, counts } = useData()
  const { settlements, loaded, denied } = useSettlements()
  const today = useCairoToday()
  const [params, setParams] = useSearchParams()
  // Names stay on the screen: they are not in the address, and nothing keeps them.
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const asked = params.get('reason') ?? ''
  const reason: HandoverReason = isReason(asked) ? asked : 'leave'
  const typed = params.get('day') ?? today
  const day = isMeant(typed) && typed <= today ? typed : today
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const file = useMemo(
    () =>
      handover({
        items: stored.items,
        movements,
        receipts,
        issueBatches,
        counts,
        settlements,
        day,
        today,
      }),
    [stored.items, movements, receipts, issueBatches, counts, settlements, day, today],
  )
  const set = (next: Record<string, string>): void => {
    const all = { ...Object.fromEntries(params), ...next }
    setParams(Object.fromEntries(Object.entries(all).filter(([, v]) => v !== '')), {
      replace: true,
    })
  }
  const { label, receiver } = REASONS[reason]
  const names = [from.trim(), to.trim()] as const
  const signatures = signaturesOf(reason, ...names)
  const asOf = `لحد ${formatDay(day)}`
  const unknown = !loaded && !denied

  return (
    <>
      <ReportShell
        title="محضر تسليم وتسلّم العهدة"
        subtitle={`السبب: ${label} · ${asOf}`}
        signatures={signatures}
        printLabel="اطبع المحضر كله"
        empty={file.held.length === 0}
        timed
        controls={
          <>
            <label className={styles.field}>
              <span>السبب</span>
              <select value={reason} onChange={(e) => set({ reason: e.target.value })}>
                {HANDOVER_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {REASONS[r].label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>لحد يوم</span>
              <input
                type="date"
                value={isRealDay(typed) ? typed : today}
                max={today}
                onChange={(e) => set({ day: e.target.value })}
              />
              {day === typed ? null : <small>التاريخ مش مظبوط، فالمحضر لحد {formatDay(day)}</small>}
            </label>
            <label className={styles.field}>
              <span>اسم أمين المخزن</span>
              <input value={from} maxLength={80} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className={styles.field}>
              <span>اسم {receiver}</span>
              <input value={to} maxLength={80} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        }
      >
        {file.drafts > 0 ? (
          <p className={keptNotice}>
            لسه فيه مستندات ما اتعتمدتش ({file.drafts})، فهي مش في المحضر.{' '}
            <Link to="/">اعتمدها أو امسحها قبل التوقيع</Link>.
          </p>
        ) : null}
        {day < today && file.postedLate > 0 ? (
          <p className={keptNotice}>
            {file.postedLate} حركة بتاريخ اليوم ده أو قبله اتسجلت بعده. لو المحضر اتطبع قبل كده،
            الأرقام هنا ممكن تختلف عنه.
          </p>
        ) : null}
        {file.held.length === 0 ? (
          <p className={styles.empty}>مفيش أصناف في المخزن.</p>
        ) : (
          <>
            <HowCounted onPaper>
              الأرصدة من الدفتر بعد تسوية فروق الجرد، بآخر سعر متسجّل لحد اليوم ده. السلف اللي لينا
              مش جوه الأرصدة، واللي علينا ما اتخصمتش منها. الناقص على الشركات بسعر الفاتورة. القيم
              دي مش بتتجمع على بعض. لو جهاز تاني شغّال من غير نت، اللي عليه بيظهر هنا بعد ما يتبعت.
            </HowCounted>
            <Warnings file={file} items={byCode} />
            <ClaimNotices unknown={unknown} twice={[]} oversettled={file.oversettled} />
            <Summary lines={linesOf(file, day)} />
            <p className={keptNote} data-tail>
              {declaration(reason, ...names)}
            </p>
          </>
        )}
      </ReportShell>

      {file.held.length > 0 ? (
        <ReportPaper title="أرصدة العهدة وقيمتها" subtitle={asOf} signatures={signatures}>
          <BalancesTable file={file} />
        </ReportPaper>
      ) : null}
      {file.differences.length > 0 ? (
        <ReportPaper title="فروق الجرد" subtitle={asOf} signatures={signatures}>
          <p className={keptNote}>
            فروق كل صنف من آخر جرد للمخزن كله اتعدّ فيه. اتسجّلت تسويات، والأرصدة في المحضر محسوبة
            بعدها.
          </p>
          <DifferencesTable file={file} items={byCode} />
        </ReportPaper>
      ) : null}
      <LoansPaper loans={file.loans} items={byCode} asOf={asOf} signatures={signatures} />
      <MissingPaper
        of={file}
        items={byCode}
        asOf={asOf}
        signatures={signatures}
        unknown={unknown}
      />
    </>
  )
}
