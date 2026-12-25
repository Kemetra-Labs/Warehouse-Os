import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { pinDaily, pinnedDaily } from '../../../data/dailyPin'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { countOf } from '../../../domain/arabicCount'
import { countedLines, dailyCodes, dailyScope, scopeLabel } from '../../../domain/count'
import { settledTwice } from '../../../domain/countCheck'
import { dailyOf, pickDaily } from '../../../domain/dailyCount'
import { cairoToday } from '../../../domain/dates'
import { postedDocuments } from '../../../domain/documents'
import { formatDay } from '../../../domain/fieldInput'
import { categoriesOf } from '../../../domain/items'
import { MAX_COUNT_LINES } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { Button } from '../../components/Button'
import styles from './Count.module.css'
import { HeldCounts } from './HeldCounts'
import { scopeRows } from './scope'
import { usePageBar } from '../../components/PageBar'

/** The route `/count`: go on with an open count, start one, or look at the ones before. */
export default function CountStart() {
  usePageBar('الجرد')
  const { counts, movements } = useData()
  const { rows } = useLedger()
  const navigate = useNavigate()
  const [scope, setScope] = useState('')
  const categories = useMemo(() => categoriesOf(rows.map((r) => r.item)), [rows])
  const open = counts.filter((c) => c.status === 'draft')
  const past = useMemo(() => postedDocuments([], [], counts), [counts])
  const twice = useMemo(
    () => new Set(counts.filter((c) => settledTwice(c, counts).length > 0).map((c) => c.id)),
    [counts],
  )
  const size = scopeRows(rows, scope).length
  const today = cairoToday()
  const todays = dailyOf(counts, today)
  // Once printed or begun, today's choice stands.
  const daily = useMemo(() => {
    const held = dailyCodes(pinnedDaily(today) ?? '')
    return held ?? pickDaily({ rows, movements, counts, today })
  }, [rows, movements, counts, today])
  const start = (of: string): void =>
    void navigate(`/count/${crypto.randomUUID()}?${new URLSearchParams({ scope: of })}`)

  return (
    <section data-column="form" className={styles.start} aria-labelledby="count-start-title">
      <h1 data-page-title id="count-start-title" className={styles.title}>
        الجرد
      </h1>
      <HeldCounts />
      {open.length > 0 ? (
        <ul className={styles.docs} aria-label="جرد مفتوح">
          {open.map((c) => (
            <li key={c.id}>
              <Link to={`/count/${c.id}`} className={styles.doc}>
                <span>
                  <b>{scopeLabel(c.scope)}</b>
                  <small>
                    بدأ <Bdi>{formatDay(c.businessDate)}</Bdi> · اتعدّ{' '}
                    {countedLines(c.lines).length} صنف
                  </small>
                </span>
                <strong>كمّل</strong>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {todays?.status === 'posted' ? (
        <p className={styles.note}>
          <Link to={`/count/${todays.id}`}>عدّ النهارده خلص</Link>. بكرة أصناف تانية.
        </p>
      ) : todays ? null : daily.length > 0 ? (
        <div className={styles.startActions}>
          <Button
            size="main"
            onClick={() => {
              pinDaily(today, dailyScope(daily))
              start(dailyScope(daily))
            }}
          >
            عدّ النهارده: {countOf(daily.length, 'item')}
          </Button>
          <p className={styles.note}>
            مختارين من اللي بيتحرك كتير، وقيمته عالية، وما اتعدّش من مدة.
          </p>
          <Link
            to={`/reports/count-sheet?${new URLSearchParams({ scope: dailyScope(daily) })}`}
            className={styles.link}
            onClick={() => pinDaily(today, dailyScope(daily))}
          >
            اطبع ورقة عدّ النهارده
          </Link>
        </div>
      ) : null}
      <label className={styles.field}>
        <span>هتجرد إيه؟</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">المخزن كله</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <p className={styles.note}>
        {size} صنف. اللي ما تعدّوش بيفضل رصيده زي ما هو، ومش بيتحسب صفر. تقدر تسيب الجرد وترجع
        تكمّله، والصرف والاستلام شغالين عادي.
      </p>
      {open.some(
        (c) => c.scope === '' || scope === '' || c.scope === scope || dailyCodes(c.scope) !== null,
      ) ? (
        <p className={styles.notice} data-testid="overlap">
          فيه جرد مفتوح بيغطي نفس الأصناف. الأحسن تكمّله بدل ما تبدأ واحد تاني.
        </p>
      ) : null}
      {size > MAX_COUNT_LINES ? (
        <p className={styles.notice} role="alert">
          الجرد الواحد آخره {MAX_COUNT_LINES} صنف. اختار فئة واجرد فئة فئة.
        </p>
      ) : null}
      <div className={styles.startActions}>
        <Button
          variant="primary"
          size="main"
          disabled={size === 0 || size > MAX_COUNT_LINES}
          onClick={() => start(scope)}
        >
          ابدأ الجرد
        </Button>
        <Link to={`/reports/count-sheet?${new URLSearchParams({ scope })}`} className={styles.link}>
          اطبع ورقة عدّ فاضية
        </Link>
      </div>
      {past.length > 0 ? (
        <>
          <h2 className={styles.h2}>جرد قبل كده</h2>
          <ul className={styles.docs} aria-label="جرد قبل كده">
            {past.map((d) => (
              <li key={d.key}>
                <Link to={d.link} className={styles.doc}>
                  <span>
                    <b>{d.party}</b>
                    <small>
                      {d.items} صنف{d.cancelled ? ' · ملغي' : ''}
                      {twice.has(d.link.split('/').pop() ?? '') ? ' · فيه فرق اتحسب مرتين' : ''}
                    </small>
                  </span>
                  <small>
                    <Bdi>{formatDay(d.businessDate)}</Bdi>
                  </small>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/reports/repeated" className={styles.link}>
            الأصناف اللي بتطلع ناقصة كل جرد
          </Link>
        </>
      ) : null}
    </section>
  )
}
