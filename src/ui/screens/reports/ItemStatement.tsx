import { useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { toMillis } from '../../../data/convert'
import { useData } from '../../../data/DataProvider'
import { isRealDay } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { buildHistory, describeDocument, type HistoryMovement } from '../../../domain/itemHistory'
import { itemLabel } from '../../../domain/itemLabel'
import { itemStatement, type StatementRow } from '../../../domain/itemStatement'
import { Bdi } from '../../components/Bdi'
import { ReportShell } from './ReportShell'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

const day = (text: string | null): string => (text !== null && isRealDay(text) ? text : '')

interface Shown {
  readonly key: string
  readonly day: string
  readonly type: string
  readonly document: string
  readonly link: string | null
  readonly party: string
  readonly received: number | null
  readonly spent: number | null
  readonly balance: number
}

/** كشف حركة صنف: where every piece came from and went, with the balance after each. */
export default function ItemStatement() {
  const { code = '' } = useParams()
  const { items, movements, counts, issueBatches } = useData()
  const [params, setParams] = useSearchParams()
  const today = useCairoToday()
  const from = day(params.get('from'))
  const to = day(params.get('to')) || today
  const item = items.find((i) => i.code === code)
  const history = useMemo(() => buildHistory(movements, code, toMillis), [movements, code])
  const report = useMemo(
    () => itemStatement({ itemCode: code, history, counts, from, to }),
    [code, history, counts, from, to],
  )
  const reps = useMemo(() => new Map(issueBatches.map((b) => [b.id, b.rep])), [issueBatches])
  const partyOf = (m: HistoryMovement): string =>
    m.supplier ?? (m.source.id === null ? undefined : reps.get(m.source.id)) ?? ''

  const rows = report.rows.map((r: StatementRow): Shown => {
    if (r.kind === 'matched') {
      return {
        key: `count-${r.id}`,
        day: r.day,
        type: 'جرد',
        document: `اتعدّ ${r.qty}، مطابق`,
        link: `/count/${r.id}`,
        party: '',
        received: null,
        spent: null,
        balance: r.balance,
      }
    }
    const { movement: m, effect } = r.entry
    const doc = describeDocument(m)
    return {
      key: m.id,
      day: m.businessDate,
      type: r.entry.reverses === null ? m.type : 'إلغاء',
      document: [doc.label, m.substituteFor ? `بديل عن ${m.substituteFor.itemCode}` : '']
        .filter((t) => t !== '')
        .join(' · '),
      link: doc.link,
      party: partyOf(m),
      received: effect > 0 ? effect : null,
      spent: effect < 0 ? -effect : null,
      balance: r.entry.balanceAfter,
    }
  })
  const set = (next: Record<string, string>): void => {
    const all = { from, to: to === today ? '' : to, ...next }
    setParams(Object.fromEntries(Object.entries(all).filter(([, v]) => v !== '')), {
      replace: true,
    })
  }

  if (!item) {
    return (
      <p className={styles.empty}>
        مفيش صنف بالكود <Bdi>{code}</Bdi>. <Link to="/items">ارجع لقائمة الأصناف</Link>
      </p>
    )
  }
  return (
    <ReportShell
      title="كشف حركة صنف"
      subtitle={
        <>
          {itemLabel(item)} · <Bdi>{item.code}</Bdi> · ص {item.page} ·{' '}
          {from === '' ? 'من أول حركة' : `من ${formatDay(from)}`} لحد {formatDay(to)}
        </>
      }
      signatures={['أمين المخزن', 'المراجع']}
      back={{ to: `/items/${item.code}`, label: 'كارت الصنف' }}
      empty={rows.length === 0}
      controls={
        <>
          <label className={styles.field}>
            <span>من يوم</span>
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => set({ from: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>لحد يوم</span>
            <input
              type="date"
              value={to}
              max={today}
              onChange={(e) => set({ to: e.target.value })}
            />
          </label>
        </>
      }
    >
      <dl className={styles.totals}>
        <div>
          <dt>أول المدة</dt>
          <dd>
            <Bdi>{report.opening}</Bdi>
          </dd>
        </div>
        <div>
          <dt>دخل</dt>
          <dd>{report.received}</dd>
        </div>
        <div>
          <dt>خرج</dt>
          <dd>{report.spent}</dd>
        </div>
        <div>
          <dt>آخر المدة</dt>
          <dd>
            <Bdi>{report.closing}</Bdi>
          </dd>
        </div>
      </dl>
      {rows.length === 0 ? (
        <p className={styles.empty}>مفيش حركة على الصنف ده في المدة دي.</p>
      ) : (
        <>
          <ul className={styles.cards} aria-label="حركة الصنف">
            {rows.map((r) => (
              <li key={r.key} className={styles.card}>
                <span className={styles.cardText}>
                  <b>
                    {r.type}{' '}
                    {r.received !== null ? (
                      <Bdi>+{r.received}</Bdi>
                    ) : r.spent !== null ? (
                      <Bdi>-{r.spent}</Bdi>
                    ) : null}
                  </b>
                  <small>
                    {formatDay(r.day)} ·{' '}
                    {r.link ? <Link to={r.link}>{r.document}</Link> : r.document}
                    {r.party === '' ? '' : ` · ${r.party}`}
                  </small>
                </span>
                <strong>
                  <Bdi>{r.balance}</Bdi>
                </strong>
              </li>
            ))}
          </ul>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">م</th>
                <th scope="col">التاريخ</th>
                <th scope="col">الحركة</th>
                <th scope="col" className={styles.nameCol}>
                  المستند
                </th>
                <th scope="col">المندوب أو الشركة</th>
                <th scope="col">دخل</th>
                <th scope="col">خرج</th>
                <th scope="col">الرصيد بعدها</th>
              </tr>
            </thead>
            <tbody>
              {from === '' ? null : (
                <tr>
                  <td />
                  <td>{formatDay(from)}</td>
                  <td colSpan={5}>رصيد أول المدة</td>
                  <td className={styles.strong}>
                    <Bdi>{report.opening}</Bdi>
                  </td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <td>{i + 1}</td>
                  <td>{formatDay(r.day)}</td>
                  <td>{r.type}</td>
                  <td className={styles.nameCol}>
                    {r.link ? <Link to={r.link}>{r.document}</Link> : r.document}
                  </td>
                  <td>{r.party}</td>
                  <td>{r.received}</td>
                  <td>{r.spent}</td>
                  <td className={styles.strong}>
                    <Bdi>{r.balance}</Bdi>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={5}>
                  الإجمالي
                </th>
                <td>{report.received}</td>
                <td>{report.spent}</td>
                <td>
                  <Bdi>{report.closing}</Bdi>
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </ReportShell>
  )
}
