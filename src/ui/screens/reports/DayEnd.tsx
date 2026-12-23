import { useMemo, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { countDay } from '../../../domain/count'
import { cairoToday, isRealDay } from '../../../domain/dates'
import {
  DAY_GROUPS,
  daySheet,
  piecesOf,
  valueOf,
  type DayDocument,
  type DayGroup,
  type DayLine,
} from '../../../domain/daySheet'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import { repeatedDeliveries } from '../../../domain/receipt'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { SizeText } from '../../components/SizeText'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'
import { isMeant } from './usePeriod'

const notice = `${styles.notice} ${styles.keep}`
const explain = `${styles.explain} ${styles.keep}`

const TITLES: Readonly<Record<DayGroup, { readonly title: string; readonly party: string }>> = {
  received: { title: 'اللي دخل', party: 'الشركة' },
  issued: { title: 'اللي اتصرف', party: 'المندوب' },
  returned: { title: 'اللي رجع', party: 'المندوب' },
  adjusted: { title: 'التسويات والجرد', party: 'الجهة' },
  cancelled: { title: 'إلغاء مستندات من أيام تانية', party: 'الجهة' },
}

/** Settlements and cancels go both ways, so theirs are written with a sign. */
const isSigned = (group: DayGroup): boolean => group === 'adjusted' || group === 'cancelled'
const written = (n: number, signed: boolean): string => (signed && n > 0 ? `+${n}` : String(n))

function Documents({ of }: { readonly of: readonly DayDocument[] }) {
  return of.map((d, i) => (
    <span key={d.key}>
      {i > 0 ? '، ' : ''}
      {d.link ? <Link to={d.link}>{d.label}</Link> : d.label}
    </span>
  ))
}

/** The same, each with the date written on it. */
function Dated({ of }: { readonly of: readonly DayDocument[] }) {
  return of.map((d, i) => (
    <span key={d.key}>
      {i > 0 ? '، ' : ''}
      <Documents of={[d]} /> (بتاريخ {formatDay(d.day)})
    </span>
  ))
}

function Group(props: {
  readonly group: DayGroup
  readonly lines: readonly DayLine[]
  readonly items: ReadonlyMap<string, Item>
}) {
  const { group, lines, items } = props
  const { title, party } = TITLES[group]
  const signed = isSigned(group)
  const withParty = lines.some((l) => l.party !== '')
  const documentOf = (l: DayLine): ReactNode => (
    <>
      {l.document.link ? <Link to={l.document.link}>{l.document.label}</Link> : l.document.label}
      {l.substituteFor === null ? null : (
        <>
          {' '}
          · بديل عن <Bdi>{l.substituteFor}</Bdi>
        </>
      )}
      {l.originalDay === null ? null : ` · بتاريخ ${formatDay(l.originalDay)}`}
      {l.cancelReason === null ? null : ` · سبب الإلغاء: ${l.cancelReason}`}
      {l.cancelledOn === null ? null : ` · اتلغى يوم ${formatDay(l.cancelledOn)}`}
    </>
  )
  const nameOf = (code: string): ReactNode => {
    const item = items.get(code)
    return (
      <>
        <Link to={`/items/${code}`}>{item?.nameAr ?? code}</Link>
        {item && item.size !== '' ? (
          <>
            {' '}
            · <SizeText size={item.size} />
          </>
        ) : null}
      </>
    )
  }
  return (
    <>
      <h2 className={styles.h3}>{title}</h2>
      <ul className={styles.cards} aria-label={title}>
        {lines.map((l) => (
          <li key={l.id} className={styles.card}>
            <span className={styles.cardText}>
              <b>{nameOf(l.itemCode)}</b>
              <small>
                {documentOf(l)}
                {l.party === '' ? '' : ` · ${l.party}`}
              </small>
              <small>
                الرصيد آخر اليوم <Bdi>{l.balance}</Bdi>
              </small>
            </span>
            <strong>
              <Bdi>{written(l.qty, signed)}</Bdi>
            </strong>
          </li>
        ))}
      </ul>
      <table className={styles.table} aria-label={title}>
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col">المستند</th>
            {withParty ? <th scope="col">{party}</th> : null}
            <th scope="col">الكود</th>
            <th scope="col" className={styles.nameCol}>
              الصنف
            </th>
            <th scope="col" className={styles.whole}>
              الكمية
            </th>
            <th scope="col">القيمة (ج)</th>
            <th scope="col">الرصيد آخر اليوم</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id}>
              <td>{i + 1}</td>
              <td>{documentOf(l)}</td>
              {withParty ? <td>{l.party}</td> : null}
              <td className={styles.whole}>
                <Bdi>{l.itemCode}</Bdi>
              </td>
              <td className={styles.nameCol}>{nameOf(l.itemCode)}</td>
              <td className={styles.strong}>
                <Bdi>{written(l.qty, signed)}</Bdi>
              </td>
              <td>
                <Bdi>{formatMoney(l.valueMinor)}</Bdi>
              </td>
              <td>
                <Bdi>{l.balance}</Bdi>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={withParty ? 5 : 4}>
              الإجمالي
            </th>
            <td>
              <Bdi>{written(piecesOf(lines), signed)}</Bdi>
            </td>
            <td>
              <Bdi>{formatMoney(valueOf(lines))}</Bdi>
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </>
  )
}

/** Documents still open that belong on the sheet: a reminder on the screen, before the sheet is printed. */
function StillOpen({ day, today }: { readonly day: string; readonly today: string }) {
  const { receipts, issueBatches, counts } = useData()
  const isOpen = (d: { readonly status: string }): boolean => d.status === 'draft'
  // A count is posted under the day its last item was counted, not the day it was started.
  const open =
    [...receipts, ...issueBatches].filter((d) => isOpen(d) && d.businessDate === day).length +
    counts.filter((c) => isOpen(c) && countDay(c, today) === day).length
  if (open === 0) return null
  return (
    <p className={styles.notice}>
      لسه فيه مستندات مفتوحة ما اتعتمدتش ({open})، فهي مش في الورقة. لو خلصت، اعتمدها من{' '}
      <Link to="/">الصفحة الرئيسية</Link> قبل ما تطبع.
    </p>
  )
}

/** ورقة آخر اليوم: what came in, went out and came back on one day, to print and sign. */
export default function DayEnd() {
  const { items, movements, issueBatches, receipts, counts } = useData()
  const [params, setParams] = useSearchParams()
  const today = cairoToday()
  const typed = params.get('day') ?? today
  const day = isMeant(typed) && typed <= today ? typed : today
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const sheet = useMemo(
    () => daySheet({ movements, issueBatches, counts, day }),
    [movements, issueBatches, counts, day],
  )
  const twice = useMemo(
    () =>
      repeatedDeliveries(receipts).filter((d) => d.receipts.some((r) => r.businessDate === day)),
    [receipts, day],
  )
  const { groups } = sheet
  const quiet = DAY_GROUPS.every((g) => groups[g].length === 0)
  // A day of nothing but cancelled documents or matching counts is still a day to sign.
  const nothing = quiet && sheet.undone.length === 0 && sheet.matched.length === 0

  return (
    <ReportShell
      title="ورقة آخر اليوم"
      subtitle={`يوم ${formatDay(day)}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={nothing}
      timed
      controls={
        <label className={styles.field}>
          <span>اليوم</span>
          <input
            type="date"
            value={isRealDay(typed) ? typed : today}
            max={today}
            onChange={(e) =>
              setParams(e.target.value === '' ? {} : { day: e.target.value }, { replace: true })
            }
          />
          {day === typed ? null : <small>التاريخ مش مظبوط، فالورقة ليوم {formatDay(day)}</small>}
        </label>
      }
    >
      <StillOpen day={day} today={today} />
      <p className={explain}>
        الورقة بتاريخ المستند
        {day === today ? '، والأرصدة لحد وقت الطباعة' : ''}. لو جهاز تاني شغّال من غير نت، اللي عليه
        بيظهر هنا بعد ما يتبعت.
      </p>
      {quiet ? (
        <p className={styles.empty}>مفيش كميات محسوبة بتاريخ اليوم ده.</p>
      ) : (
        <dl className={`${styles.totals} ${styles.keep}`}>
          <div>
            <dt>قطع دخلت</dt>
            <dd>{piecesOf(groups.received)}</dd>
          </div>
          <div>
            <dt>قطع اتصرفت</dt>
            <dd>{piecesOf(groups.issued)}</dd>
          </div>
          <div>
            <dt>قطع رجعت</dt>
            <dd>{piecesOf(groups.returned)}</dd>
          </div>
          {(['adjusted', 'cancelled'] as const).map((g) =>
            groups[g].length === 0 ? null : (
              <div key={g}>
                <dt>{g === 'adjusted' ? 'تسويات' : 'إلغاءات'}</dt>
                <dd>
                  <Bdi>{written(piecesOf(groups[g]), true)}</Bdi>
                </dd>
              </div>
            ),
          )}
        </dl>
      )}
      {twice.length > 0 ? (
        <p className={notice}>
          الورقة مش نهائية: إذن متسجّل أكتر من مرة، فالكمية ممكن تكون داخلة مرتين (
          {twice.map((d, i) => (
            <span key={d.receipts.map((r) => r.id).join()}>
              {i > 0 ? '، ' : ''}
              إذن <Bdi>{d.deliveryNo}</Bdi>
            </span>
          ))}
          ).
        </p>
      ) : null}
      {sheet.late.length > 0 ? (
        <p className={notice}>
          اتسجّل أو اتبعت بعد ما اليوم خلص، فممكن ورقة اتطبعت يومها ما يكونش فيها:{' '}
          <Documents of={sheet.late} />.
        </p>
      ) : null}
      {sheet.elsewhere.length > 0 ? (
        <p className={notice}>
          اتسجّل أو اتبعت في اليوم ده بتاريخ تاني، فمش في الجداول هنا، بس داخل في الأرصدة:{' '}
          <Dated of={sheet.elsewhere} />.
        </p>
      ) : null}
      {sheet.rebalanced.length > 0 ? (
        <p className={notice}>
          تاريخه قبل اليوم ده واتبعت بعده، فغيّر أرصدة في الورقة دي: <Dated of={sheet.rebalanced} />
          .
        </p>
      ) : null}
      {sheet.matched.length > 0 ? (
        <p className={explain}>
          جرد طلع مطابق من غير فروق: <Documents of={sheet.matched} />.
        </p>
      ) : null}
      {sheet.undone.length > 0 ? (
        <p className={explain}>
          اتسجّل واتلغى في نفس اليوم، فمش محسوب: <Documents of={sheet.undone} />.
        </p>
      ) : null}
      {DAY_GROUPS.map((group) =>
        groups[group].length === 0 ? null : (
          <Group key={group} group={group} lines={groups[group]} items={byCode} />
        ),
      )}
    </ReportShell>
  )
}
