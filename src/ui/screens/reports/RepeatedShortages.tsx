import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { countOf } from '../../../domain/arabicCount'
import { formatDay } from '../../../domain/fieldInput'
import { itemLabel } from '../../../domain/itemLabel'
import { formatMoney } from '../../../domain/money'
import {
  repeatedShortages,
  type Clue,
  type RepeatedShortage,
  type Shortage,
} from '../../../domain/repeatedShortages'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { useCairoToday } from '../../useCairoToday'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'
import { SortTh, useSort, type SortColumns } from './sort'

const TITLE = 'العجز المتكرر في الجرد'
const SIGNATURES = ['أمين المخزن', 'المراجع']
const USUAL = 12
/** Months back; 0 is everything. */
const PERIODS: readonly (readonly [months: number, label: string])[] = [
  [6, 'آخر 6 شهور'],
  [12, 'آخر سنة'],
  [24, 'آخر سنتين'],
  [0, 'من أول التسجيل'],
]

/** The same day `months` before `today`, or the last day of that month when it has no such day. */
function monthsBack(today: string, months: number): string {
  const [y = 0, m = 0, d = 0] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10)
}

const timesOf = (r: RepeatedShortage): string => `${r.shortages.length} من ${r.counts}`
const issuedOf = (r: RepeatedShortage): number =>
  r.shortages.reduce((n, s) => n + s.between.issued, 0)

function verdictText(r: RepeatedShortage): string {
  if (r.verdict === 'recording') return 'غالبًا غلطة تسجيل أو عدّ'
  if (r.verdict === 'damaged') return 'مكتوب إنه تالف'
  if (r.verdict === 'explained') return 'ليه تفسير محتمل'
  if (r.verdict === 'partly') return `${r.explained} من ${r.shortages.length} ليه تفسير محتمل`
  return 'ما لقيناش تفسير في الدفتر'
}

function clueText(clue: Clue, nameOf: (code: string) => string): string {
  if (clue.kind === 'swap')
    return `${nameOf(clue.itemCode)} طلع زيادة بنفس العدد في نفس الجرد، فممكن واحد اتسجّل مكان التاني`
  if (clue.kind === 'found')
    return `نفس العدد طلع زيادة في جرد ${formatDay(clue.day)}، فممكن العدّ كان غلط`
  if (clue.kind === 'late')
    return `${countOf(clue.qty, 'piece')} خرجت قبل الجرد وما اتسجّلتش غير بعده`
  if (clue.kind === 'receipt')
    return `استلام فيه ${countOf(clue.qty, 'piece')} اتلغى بعد الجرد، فممكن ما كانتش وصلت أصلًا`
  return `مكتوب في الجرد: ${clue.kind === 'said' ? clue.reason : 'تالف'}`
}

function shortageText(s: Shortage, nameOf: (code: string) => string): string {
  if (s.clues.length > 0) return s.clues.map((c) => clueText(c, nameOf)).join('. ')
  if (s.between.issued > 0) return 'ما لقيناش تفسير في الدفتر'
  return s.between.since === null
    ? 'ما لقيناش تفسير في الدفتر، وما اتصرفش منه حاجة قبل الجرد'
    : 'ما لقيناش تفسير في الدفتر، وما اتصرفش منه حاجة بين الجردين'
}

const SORTS: SortColumns<RepeatedShortage> = {
  name: (r) => r.item.nameAr,
  times: (r) => r.shortages.length,
  pieces: (r) => r.pieces,
  issued: issuedOf,
  value: (r) => r.valueMinor,
  verdict: verdictText,
}

/** كشف العجز المتكرر: every item short in two counts or more, or one of them count by count. */
export default function RepeatedShortages() {
  const { items, movements, counts, issueBatches } = useData()
  const [params, setParams] = useSearchParams()
  const today = useCairoToday()
  const asked = params.get('months')
  const period = PERIODS.find(([n]) => String(n) === asked) ?? PERIODS.find(([n]) => n === USUAL)!
  const [months, label] = period
  const from = months === 0 ? '' : monthsBack(today, months)
  const rows = useMemo(
    () => repeatedShortages({ items, movements, counts, issueBatches, from }),
    [items, movements, counts, issueBatches, from],
  )
  const set = (next: Record<string, string>): URLSearchParams =>
    new URLSearchParams({ ...Object.fromEntries(params), ...next })
  const linkTo = (code: string): string => `/reports/repeated?${set({ item: code })}`
  const code = params.get('item')
  const controls = (
    <label className={styles.field}>
      <span>الجرد في</span>
      <select
        value={months}
        onChange={(e) => setParams(set({ months: e.target.value }), { replace: true })}
      >
        {PERIODS.map(([n, text]) => (
          <option key={n} value={n}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )

  if (code !== null) {
    const list = set({})
    list.delete('item')
    const item = items.find((i) => i.code === code)
    const row = rows.find((r) => r.item.code === code)
    return (
      <ReportShell
        title="تفاصيل عجز صنف"
        subtitle={
          <>
            {item ? `${itemLabel(item)} · ` : ''}
            <Bdi>{code}</Bdi> · {label}
          </>
        }
        signatures={SIGNATURES}
        back={{ to: `/reports/repeated${list.size > 0 ? `?${list}` : ''}`, label: TITLE }}
        empty={!row}
        controls={controls}
      >
        {row ? (
          <Details row={row} items={items} />
        ) : (
          <p className={styles.empty}>الصنف ده ما طلعش ناقص في جردين أو أكتر في المدة دي.</p>
        )}
      </ReportShell>
    )
  }

  return (
    <ReportShell
      title={TITLE}
      subtitle={`أصناف طلعت ناقصة في جردين أو أكتر · ${label} لحد ${formatDay(today)}`}
      signatures={SIGNATURES}
      empty={rows.length === 0}
      controls={controls}
    >
      {rows.length === 0 ? (
        <p className={styles.empty}>مفيش صنف طلع ناقص في جردين أو أكتر في المدة دي.</p>
      ) : (
        <List rows={rows} linkTo={linkTo} />
      )}
    </ReportShell>
  )
}

function List({
  rows,
  linkTo,
}: {
  readonly rows: readonly RepeatedShortage[]
  readonly linkTo: (code: string) => string
}) {
  const { sorted, head } = useSort(SORTS)
  const pieces = rows.reduce((n, r) => n + r.pieces, 0)
  const value = rows.reduce((n, r) => n + r.valueMinor, 0)
  const unexplained = rows.filter((r) => r.verdict === 'unexplained').length
  return (
    <>
      <dl className={styles.totals}>
        <div>
          <dt>أصناف</dt>
          <dd>{rows.length}</dd>
        </div>
        <div>
          <dt>من غير تفسير</dt>
          <dd>{unexplained}</dd>
        </div>
        <div>
          <dt>قطع ناقصة</dt>
          <dd>{pieces}</dd>
        </div>
        <div className={styles.wideTotal}>
          <dt>قيمتها (ج)</dt>
          <dd>
            <Bdi>{formatMoney(value)}</Bdi>
          </dd>
        </div>
      </dl>
      <HowCounted onPaper>
        «2 من 3» يعني الصنف اتعدّ في 3 جردات وطلع ناقص في 2. «اتصرف قبل العجز» هو اللي اتسجّل صرفه
        من الجرد اللي قبله لحد الجرد اللي نقص فيه. التفسير بيتقري من الدفتر: صنف زاد بنفس العدد، أو
        عدّ اتصلّح في الجرد اللي بعده، أو صرف أو سلفة اتسجّلوا متأخر، أو استلام اتلغى بعد الجرد، أو
        السبب المكتوب في الجرد. ده بيقول تدوّر فين، ومش حكم على حد. الجرد الملغي مش محسوب، وجرد
        الإكسيل القديم معروف منه العجز بس.
      </HowCounted>
      <ul className={styles.cards} aria-label={TITLE}>
        {rows.map((r) => (
          <li key={r.item.code}>
            <Link to={linkTo(r.item.code)} className={styles.card}>
              <span className={styles.cardText}>
                <b>
                  <ItemName item={r.item} />
                </b>
                <small>
                  <Bdi>{r.item.code}</Bdi> · طلع ناقص في {timesOf(r)}
                  {r.matchedLast ? ' · آخر جرد مظبوط' : ''}
                </small>
                <small>
                  اتصرف قبل العجز {issuedOf(r)} · <Bdi>{formatMoney(r.valueMinor)}</Bdi> ج
                </small>
                <small>{verdictText(r)}</small>
              </span>
              <span className={styles.ask}>
                <small>ناقص</small>
                <strong>{r.pieces}</strong>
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
            <SortTh {...head('times')} numbers>
              ناقص في كام جرد
            </SortTh>
            <SortTh {...head('pieces')} numbers>
              قطع ناقصة
            </SortTh>
            <SortTh {...head('issued')} numbers>
              اتصرف قبل العجز
            </SortTh>
            <SortTh className={styles.money} {...head('value')} numbers>
              القيمة (ج)
            </SortTh>
            <SortTh {...head('verdict')}>التفسير</SortTh>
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
                <Link to={linkTo(r.item.code)}>{r.item.nameAr}</Link>
              </td>
              <td>
                <SizeText size={r.item.size} />
              </td>
              <td>
                {timesOf(r)}
                {r.matchedLast ? ' · آخر جرد مظبوط' : ''}
              </td>
              <td className={styles.strong}>{r.pieces}</td>
              <td>{issuedOf(r)}</td>
              <td className={styles.money}>
                <Bdi>{formatMoney(r.valueMinor)}</Bdi>
              </td>
              <td>{verdictText(r)}</td>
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
              <Bdi>{formatMoney(value)}</Bdi>
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </>
  )
}

function CountDay({ s }: { readonly s: Shortage }) {
  return s.countId === null ? (
    <>{formatDay(s.day)} (الإكسيل)</>
  ) : (
    <Link to={`/count/${s.countId}`}>{formatDay(s.day)}</Link>
  )
}

function Details({
  row,
  items,
}: {
  readonly row: RepeatedShortage
  readonly items: readonly Item[]
}) {
  const nameOf = (code: string): string => {
    const item = items.find((i) => i.code === code)
    return item ? itemLabel(item) : code
  }
  const issues = row.shortages.flatMap((s) => s.between.issues.map((issue) => ({ s, issue })))
  return (
    <>
      <p className={styles.notice}>
        طلع ناقص في {timesOf(row)} جرد. الناقص كله {countOf(row.pieces, 'piece')} بقيمة{' '}
        <Bdi>{formatMoney(row.valueMinor)}</Bdi> ج. {verdictText(row)}
        {row.matchedLast ? '، وآخر جرد طلع مظبوط' : ''}.
      </p>
      <h2 className={styles.h3}>كل جرد نقص فيه</h2>
      <ul className={styles.cards} aria-label="كل جرد نقص فيه">
        {row.shortages.map((s) => (
          <li key={s.key} className={styles.card}>
            <span className={styles.cardText}>
              <b>
                جرد <CountDay s={s} />
              </b>
              <small>
                {s.between.since === null
                  ? 'من أول التسجيل'
                  : `من جرد ${formatDay(s.between.since)} (${s.between.start})`}
                : دخل {s.between.received} · رجع {s.between.returned} · اتصرف {s.between.issued}
                {s.between.other === 0 ? null : (
                  <>
                    {' '}
                    · تسويات وغيرها <Bdi>{s.between.other}</Bdi>
                  </>
                )}
              </small>
              <small>
                الدفتر <Bdi>{s.book}</Bdi> · الفعلي <Bdi>{s.counted}</Bdi>
                {s.reason === null ? '' : ` · ${s.reason}`}
              </small>
              <small>{shortageText(s, nameOf)}</small>
            </span>
            <span className={styles.ask}>
              <small>ناقص</small>
              <strong>{s.short}</strong>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table} data-testid="counts">
        <thead>
          <tr>
            <th scope="col">الجرد</th>
            <th scope="col">بعد الجرد اللي قبله</th>
            <th scope="col">دخل</th>
            <th scope="col">رجع</th>
            <th scope="col">اتصرف</th>
            <th scope="col">تسويات وغيرها</th>
            <th scope="col">الدفتر</th>
            <th scope="col">الفعلي</th>
            <th scope="col">ناقص</th>
            <th scope="col">السبب المكتوب</th>
            <th scope="col" className={styles.nameCol}>
              التفسير
            </th>
          </tr>
        </thead>
        <tbody>
          {row.shortages.map((s) => (
            <tr key={s.key}>
              <td className={styles.whole}>
                <CountDay s={s} />
              </td>
              <td>{s.between.since === null ? 'أول جرد' : s.between.start}</td>
              <td>{s.between.received}</td>
              <td>{s.between.returned}</td>
              <td>{s.between.issued}</td>
              <td>
                <Bdi>{s.between.other}</Bdi>
              </td>
              <td>
                <Bdi>{s.book}</Bdi>
              </td>
              <td>
                <Bdi>{s.counted}</Bdi>
              </td>
              <td className={styles.strong}>{s.short}</td>
              <td>{s.reason ?? ''}</td>
              <td className={styles.nameCol}>{shortageText(s, nameOf)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className={styles.h3}>اللي اتصرف قبل كل عجز</h2>
      {issues.length === 0 ? (
        <p className={styles.empty}>مفيش صرف متسجّل قبل أي عجز منهم.</p>
      ) : (
        <>
          <ul className={styles.cards} aria-label="اللي اتصرف قبل كل عجز">
            {issues.map(({ s, issue }) => (
              <li key={`${s.key}-${issue.id}`} className={styles.card}>
                <span className={styles.cardText}>
                  <b>
                    <IssueLink issue={issue} />
                  </b>
                  <small>
                    {[formatDay(issue.day), issue.rep, permitsOf(issue)]
                      .filter((t) => t !== '')
                      .join(' · ')}
                  </small>
                  <small>
                    قبل جرد {formatDay(s.day)}
                    {issue.cancelled ? ' · اتلغى بعد الجرد' : ''}
                  </small>
                </span>
                <strong>{issue.qty}</strong>
              </li>
            ))}
          </ul>
          <table className={styles.table} data-testid="issues">
            <thead>
              <tr>
                <th scope="col">قبل جرد</th>
                <th scope="col">يوم الصرف</th>
                <th scope="col">الدفعة</th>
                <th scope="col">المندوب</th>
                <th scope="col">الأذون</th>
                <th scope="col">اتصرف</th>
              </tr>
            </thead>
            <tbody>
              {issues.map(({ s, issue }) => (
                <tr key={`${s.key}-${issue.id}`}>
                  <td className={styles.whole}>{formatDay(s.day)}</td>
                  <td className={styles.whole}>{formatDay(issue.day)}</td>
                  <td>
                    <IssueLink issue={issue} />
                    {issue.cancelled ? ' (اتلغى بعد الجرد)' : ''}
                  </td>
                  <td>{issue.rep}</td>
                  <td>{issue.permits.join('، ')}</td>
                  <td className={styles.strong}>{issue.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}

type Issued = Shortage['between']['issues'][number]

const permitsOf = (issue: Issued): string =>
  issue.permits.length > 0 ? `أذون ${issue.permits.join('، ')}` : ''

function IssueLink({ issue }: { readonly issue: Issued }) {
  return issue.batchId === null ? (
    issue.label
  ) : (
    <Link to={`/issue/${issue.batchId}`}>{issue.label}</Link>
  )
}
