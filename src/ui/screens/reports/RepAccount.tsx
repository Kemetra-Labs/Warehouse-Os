import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { cairoToday } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import {
  netMinorOf,
  netOf,
  repKey,
  repStatements,
  totalOf,
  type RepStatement,
  type Taken,
} from '../../../domain/repStatement'
import { Bdi } from '../../components/Bdi'
import { SizeText } from '../../components/SizeText'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import styles from './Reports.module.css'
import { usePeriod } from './usePeriod'

const explain = `${styles.explain} ${styles.keep}`
const notice = `${styles.notice} ${styles.keep}`

interface Row extends Taken {
  readonly key: string
  readonly title: ReactNode
  readonly detail: ReactNode
}

function Totals({ of }: { readonly of: Taken }) {
  return (
    <dl className={styles.totals}>
      <div>
        <dt>قطع خدها</dt>
        <dd>{of.issued}</dd>
      </div>
      <div>
        <dt>رجّع منها</dt>
        <dd>{of.returned}</dd>
      </div>
      <div>
        <dt>الصافي</dt>
        <dd>
          <Bdi>{netOf(of)}</Bdi>
        </dd>
      </div>
      <div>
        <dt>قيمة الصافي (ج)</dt>
        <dd>
          <Bdi>{formatMoney(netMinorOf(of))}</Bdi>
        </dd>
      </div>
    </dl>
  )
}

const SORTS: SortColumns<Row> = {
  issued: (r) => r.issued,
  returned: (r) => r.returned,
  net: (r) => netOf(r),
  issuedMinor: (r) => r.issuedMinor,
  returnedMinor: (r) => r.returnedMinor,
  netMinor: (r) => netMinorOf(r),
}

/** Any of the three lists: cards on the phone, a table on the desk and on paper. */
function Rows(props: {
  readonly label: string
  readonly titleHead: string
  readonly detailHead: string
  readonly rows: readonly Row[]
  readonly total: Taken
}) {
  const { label, titleHead, detailHead, rows, total } = props
  const { sorted, head } = useSort(SORTS)
  return (
    <>
      <ul className={styles.cards} aria-label={label}>
        {rows.map((r) => (
          <li key={r.key} className={styles.card}>
            <span className={styles.cardText}>
              <b>{r.title}</b>
              <small>{r.detail}</small>
              <small>
                خد {r.issued}
                {r.returned > 0 ? `، رجّع ${r.returned}` : ''} ·{' '}
                <Bdi>{formatMoney(netMinorOf(r))}</Bdi> ج
              </small>
            </span>
            <span className={styles.ask}>
              <small>الصافي</small>
              <strong>
                <Bdi>{netOf(r)}</Bdi>
              </strong>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col" className={styles.nameCol}>
              {titleHead}
            </th>
            <th scope="col">{detailHead}</th>
            <SortTh {...head('issued')} numbers>
              خد
            </SortTh>
            <SortTh {...head('returned')} numbers>
              رجّع
            </SortTh>
            <SortTh {...head('net')} numbers>
              الصافي
            </SortTh>
            <SortTh className={styles.money} {...head('issuedMinor')} numbers>
              قيمة اللي خده
            </SortTh>
            <SortTh className={styles.money} {...head('returnedMinor')} numbers>
              قيمة المرتجع
            </SortTh>
            <SortTh className={styles.money} {...head('netMinor')} numbers>
              قيمة الصافي (ج)
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {sorted(rows).map((r, i) => (
            <tr key={r.key}>
              <td>{i + 1}</td>
              <td className={styles.nameCol}>{r.title}</td>
              <td>{r.detail}</td>
              <td>{r.issued}</td>
              <td>{r.returned}</td>
              <td className={styles.strong}>
                <Bdi>{netOf(r)}</Bdi>
              </td>
              <td className={styles.money}>{formatMoney(r.issuedMinor)}</td>
              <td className={styles.money}>{formatMoney(r.returnedMinor)}</td>
              <td className={styles.money}>
                <Bdi>{formatMoney(netMinorOf(r))}</Bdi>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              الإجمالي
            </th>
            <td>{total.issued}</td>
            <td>{total.returned}</td>
            <td>
              <Bdi>{netOf(total)}</Bdi>
            </td>
            <td className={styles.money}>{formatMoney(total.issuedMinor)}</td>
            <td className={styles.money}>{formatMoney(total.returnedMinor)}</td>
            <td className={styles.money}>
              <Bdi>{formatMoney(netMinorOf(total))}</Bdi>
            </td>
          </tr>
        </tfoot>
      </table>
    </>
  )
}

/** What keeps the figures from being final: read before anyone signs. */
function UnsettledNotice({ reps }: { readonly reps: readonly RepStatement[] }) {
  const over = reps.flatMap((r) => r.unsettled)
  if (over.length === 0) return null
  return (
    <p className={notice}>
      مرتجع مسجّل أكتر من اللي اتصرف، في{' '}
      {over.map((b, i) => (
        <span key={b.id}>
          {i > 0 ? '، ' : ''}
          <Link to={`/issue/${b.id}`}>دفعة {b.number}</Link> (زيادة {b.extra})
        </span>
      ))}
      . الزيادة مش محسوبة في الصافي. راجع الدفعة قبل ما حد يوقّع.
    </p>
  )
}

function Statement({ rep }: { readonly rep: RepStatement }) {
  return (
    <>
      {rep.spellings.length > 0 ? (
        <p className={explain}>الاسم مكتوب كمان: {rep.spellings.join('، ')}. اتحسبوا مندوب واحد.</p>
      ) : null}
      {rep.earlier.pieces > 0 ? (
        <p className={notice}>
          ورجّع في المدة دي {rep.earlier.pieces} من دفعات قبلها، بقيمة{' '}
          {formatMoney(rep.earlier.minor)} ج. دول مش محسوبين في الأرقام هنا.
        </p>
      ) : null}
      {rep.batches.length > 0 ? <Lists rep={rep} /> : null}
    </>
  )
}

function Lists({ rep }: { readonly rep: RepStatement }) {
  const { items } = useData()
  const names = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  return (
    <>
      <h2 className={styles.h3}>الدفعات</h2>
      <Rows
        label="دفعات المندوب"
        titleHead="الدفعة"
        detailHead="الأذون"
        total={rep}
        rows={rep.batches.map((b) => ({
          ...b,
          key: b.id,
          title: (
            <>
              <Link to={`/issue/${b.id}`}>دفعة {b.number}</Link> · {formatDay(b.day)}
            </>
          ),
          detail: b.permits.length > 0 ? `أذون ${b.permits.join('، ')}` : 'من غير أذون',
        }))}
      />
      <h2 className={styles.h3}>الأصناف</h2>
      <Rows
        label="أصناف المندوب"
        titleHead="الصنف"
        detailHead="الكود والمقاس"
        total={rep}
        rows={rep.items.map((r) => {
          const item = names.get(r.itemCode)
          return {
            ...r,
            key: r.itemCode,
            title: <Link to={`/items/${r.itemCode}`}>{item?.nameAr ?? r.itemCode}</Link>,
            detail: (
              <>
                <Bdi>{r.itemCode}</Bdi>
                {item && item.size !== '' ? (
                  <>
                    {' '}
                    · <SizeText size={item.size} />
                  </>
                ) : null}
              </>
            ),
          }
        })}
      />
    </>
  )
}

/** كشف حساب المندوب: every representative of the period, or one with their batches and items. */
export default function RepAccount() {
  const { movements, issueBatches } = useData()
  const { from, to, params, set, fields } = usePeriod(`${cairoToday().slice(0, 7)}-01`)
  const name = params.get('name') ?? ''
  const reps = useMemo(
    () => repStatements({ issueBatches, movements, from, to }),
    [issueBatches, movements, from, to],
  )
  // Everyone ever issued to, so that a quiet month does not take the chosen name off the list.
  const everyone = useMemo(
    () => repStatements({ issueBatches, movements: [], from: '0000', to: '9999' }),
    [issueBatches],
  )
  const key = name === '' ? null : repKey(name)
  const chosen = reps.find((r) => r.key === key)
  const known = everyone.find((r) => r.key === key)
  const shownName = known?.name ?? name
  const empty = key === null ? reps.length === 0 : !chosen
  const total = chosen ?? totalOf(reps)
  const linkTo = (rep: string): string =>
    `?${new URLSearchParams({ name: rep, from, to }).toString()}`

  return (
    <ReportShell
      title="كشف حساب المندوب"
      subtitle={`${key === null ? 'كل المناديب' : shownName} · من ${formatDay(from)} لحد ${formatDay(to)}`}
      signatures={key === null ? ['أمين المخزن', 'المراجع'] : ['أمين المخزن', 'المندوب', 'المراجع']}
      empty={empty}
      controls={
        <>
          <label className={styles.field}>
            <span>المندوب</span>
            <select value={shownName} onChange={(e) => set({ name: e.target.value })}>
              <option value="">كل المناديب</option>
              {key !== null && !known ? <option value={name}>{name}</option> : null}
              {everyone.map((r) => (
                <option key={r.key} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          {fields}
        </>
      }
    >
      {empty ? (
        <p className={styles.empty}>
          مفيش دفعات صرف معتمدة على التطبيق {key === null ? '' : `لـ${shownName} `}في المدة دي.
        </p>
      ) : (
        <>
          <Totals of={total} />
          <HowCounted onPaper>
            المدة بتاريخ الدفعة. المرتجع محسوب على دفعته حتى لو رجع بعد المدة، بسعر يوم الصرف.
            الملغي وملف الإكسيل القديم والمرتجع اللي ما اتسجلش على دفعة مش محسوبين.
          </HowCounted>
          <UnsettledNotice reps={chosen ? [chosen] : reps} />
          {chosen ? (
            <Statement rep={chosen} />
          ) : (
            <Rows
              label="المناديب"
              titleHead="المندوب"
              detailHead="الدفعات"
              total={total}
              rows={reps.map((r) => ({
                ...r,
                title: <Link to={linkTo(r.name)}>{r.name}</Link>,
                detail: [
                  `دفعات: ${r.batches.length}`,
                  r.earlier.pieces > 0 ? `رجّع ${r.earlier.pieces} من دفعات قبل المدة` : '',
                  r.spellings.length > 0 ? `مكتوب كمان: ${r.spellings.join('، ')}` : '',
                ]
                  .filter((t) => t !== '')
                  .join(' · '),
              }))}
            />
          )}
        </>
      )}
    </ReportShell>
  )
}
