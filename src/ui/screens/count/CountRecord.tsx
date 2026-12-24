import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../app/AuthProvider'
import { toMillis } from '../../../data/convert'
import { useData } from '../../../data/DataProvider'
import { getDeviceId } from '../../../data/deviceId'
import type { CancelAttempt } from '../../../data/posting'
import { cancelCount } from '../../../data/repos/counts'
import { countSummary, scopeLabel, variance } from '../../../domain/count'
import { settledTwice } from '../../../domain/countCheck'
import { cairoToday } from '../../../domain/dates'
import type { CountRow } from '../../../domain/entry'
import { formatDay } from '../../../domain/fieldInput'
import { Bdi } from '../../components/Bdi'
import { CancelAction, CancelledNote, type CancelNoun } from '../../components/CancelAction'
import { Seal } from '../../components/Seal'
import { ReportShell } from '../reports/ReportShell'
import report from '../reports/Reports.module.css'
import styles from './Count.module.css'
import { CountStats } from './CountReview'
import { COUNT_SIGNATURES, CountTable, recordLines, UNCOUNTED_NOTE } from './CountTable'
import { signed } from './scope'

const COUNT_NOUN: CancelNoun = { word: 'الجرد', cancelled: 'اتلغى' }
const CANCEL_PRESETS = ['العدّ كان غلط', 'اتجرد مرتين']
const CANCEL_SUMMARY = 'الإلغاء بيرجّع الأرصدة اللي الجرد عدّلها زي ما كانت.'

/** A posted count: the minutes (محضر الجرد) to print and sign, and the way to cancel it. */
export function CountRecord({ count }: { readonly count: CountRow }) {
  const { state } = useAuth()
  const { items, movements, counts, outbox } = useData()
  const [diffsOnly, setDiffsOnly] = useState(false)
  // It takes the place of the review, which may have been scrolled to its last difference.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const all = useMemo(() => recordLines(count, byCode), [count, byCode])
  const lines = diffsOnly ? all.filter((l) => variance(l) !== 0) : all
  const twice = useMemo(() => settledTwice(count, counts), [count, counts])
  const summary = countSummary(count.lines)
  const cancelled = count.status === 'cancelled'
  const at = toMillis(cancelled ? count.cancelledAt : count.postedAt)

  const cancel = (reason: string): Promise<CancelAttempt> => {
    if (state.status !== 'signedIn') return Promise.reject(new Error('not signed in'))
    const author = { uid: state.user.uid, deviceId: getDeviceId() }
    return cancelCount(count, { ...author, reason, movements }, outbox)
  }

  return (
    <ReportShell
      title={cancelled ? 'محضر جرد (ملغي)' : 'محضر جرد'}
      subtitle={`${scopeLabel(count.scope)} · ${formatDay(count.businessDate)} · ${summary.counted} صنف اتعدّ، ${summary.differences} فيهم فرق${diffsOnly ? ' · الفروق بس' : ''}`}
      signatures={COUNT_SIGNATURES}
      back={{ to: '/count', label: 'الجرد' }}
      controls={
        <label className={report.check}>
          <input
            type="checkbox"
            checked={diffsOnly}
            onChange={(e) => setDiffsOnly(e.target.checked)}
          />
          الفروق بس
        </label>
      }
    >
      <div className={styles.screenOnly}>
        <div className={styles.sealRow}>
          <CountStats lines={count.lines} />
          <Seal
            variant={cancelled ? 'cancelled' : 'posted'}
            date={formatDay(at > 0 ? cairoToday(new Date(at)) : count.businessDate)}
            docNumber="جرد"
          />
        </div>
        {twice.length > 0 ? (
          <p className={styles.notice} role="alert">
            فرق الأصناف دي اتحسب مرتين، هنا وفي جرد تاني اتعتمد من غير ما يشوف ده:{' '}
            {twice.map((code) => byCode.get(code)?.nameAr ?? code).join('، ')}. اعمل جرد جديد ليهم
            عشان رصيدهم يتظبط.
          </p>
        ) : null}
        {cancelled ? <CancelledNote noun={COUNT_NOUN} reason={count.cancelReason} /> : null}
      </div>
      <ul className={report.cards} aria-label="محضر الجرد">
        {lines.map((l) => (
          <li key={l.itemCode} className={report.card}>
            <span className={report.cardText}>
              <b>{byCode.get(l.itemCode)?.nameAr ?? l.itemCode}</b>
              <small>
                <Bdi>{l.itemCode}</Bdi> · الدفتر <Bdi>{l.bookQty}</Bdi> · الفعلي {l.countedQty}
                {l.reason === null ? null : ` · ${l.reason}`}
              </small>
            </span>
            <strong>
              <Bdi>{signed(variance(l))}</Bdi>
            </strong>
          </li>
        ))}
      </ul>
      <CountTable lines={lines} byCode={byCode} valueMinor={summary.valueMinor} />
      {/* What the signatures vouch for stays on their page. */}
      <p className={styles.uncountedNote} data-tail>
        {diffsOnly
          ? 'المحضر ده فيه الفروق بس. باقي الأصناف طلعت مطابقة أو ما اتعدّتش، ورصيدها زي ما هو.'
          : UNCOUNTED_NOTE}
      </p>
      {!cancelled ? (
        <div className={styles.screenOnly}>
          <CancelAction
            noun={COUNT_NOUN}
            presets={CANCEL_PRESETS}
            summary={CANCEL_SUMMARY}
            onCancel={cancel}
            onCancelled={() => undefined}
          />
        </div>
      ) : null}
    </ReportShell>
  )
}
