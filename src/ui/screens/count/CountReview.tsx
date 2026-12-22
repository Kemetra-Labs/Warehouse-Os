import { useRef, useState } from 'react'
import { useOnline } from '../../../app/useOnline'
import type { ItemRow } from '../../../data/deriveLedger'
import { useSyncState } from '../../../data/sync'
import {
  COUNT_REASONS,
  countedLines,
  countSummary,
  DEFAULT_COUNT_REASON,
  movedSince,
  variance,
  type CountDraft,
} from '../../../domain/count'
import { formatMoney } from '../../../domain/money'
import { Bdi } from '../../components/Bdi'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import styles from './Count.module.css'
import { signed } from './scope'

export function CountStats({ lines }: Pick<CountDraft, 'lines'>) {
  const s = countSummary(lines)
  return (
    <dl className={styles.stats} data-testid="count-summary">
      <div>
        <dt>اتعدّ</dt>
        <dd>{s.counted}</dd>
      </div>
      <div>
        <dt>مطابق</dt>
        <dd>{s.matched}</dd>
      </div>
      <div>
        <dt>زيادة (قطعة)</dt>
        <dd>{s.surplus}</dd>
      </div>
      <div>
        <dt>عجز (قطعة)</dt>
        <dd>{s.shortage}</dd>
      </div>
      <div className={styles.wide}>
        <dt>صافي قيمة الفروق (ج)</dt>
        <dd>
          <Bdi>{formatMoney(s.valueMinor)}</Bdi>
        </dd>
      </div>
    </dl>
  )
}

export interface CountReviewProps {
  readonly draft: CountDraft
  readonly rows: readonly ItemRow[]
  readonly balanceOf: (itemCode: string) => number
  readonly onReason: (itemCode: string, reason: string) => void
  /** Holds what was counted of an item against its balance of now. */
  readonly onRecount: (itemCode: string, qty: number) => void
  readonly onBack: () => void
  /** Settles when the count is queued; resolves to why it was refused, or null. */
  readonly onPost: () => Promise<string | null>
}

/** The differences, each with its reason, and what was not counted; then اعتماد. */
export function CountReview(props: CountReviewProps) {
  const { draft, rows, balanceOf } = props
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sent = useRef(false)
  const online = useOnline()
  const sync = useSyncState()

  const names = new Map(rows.map((r) => [r.item.code, r.item]))
  const lines = countedLines(draft.lines)
  const moved = movedSince(draft.lines, balanceOf)
  const changes = lines.filter((l) => variance(l) !== 0).length
  const shown = lines
    .filter((l) => variance(l) !== 0 || moved.has(l.itemCode))
    .sort((a, b) => (names.get(a.itemCode)?.page ?? 0) - (names.get(b.itemCode)?.page ?? 0))
  const counted = new Set(lines.map((l) => l.itemCode))
  const uncounted = rows.filter((r) => !counted.has(r.item.code)).length

  const post = (): void => {
    if (sent.current) return
    sent.current = true
    setBusy(true)
    setError(null)
    props
      .onPost()
      .then(setError)
      .catch(() => setError('ما قدرناش نعتمد الجرد. جرّب تاني.'))
      .finally(() => {
        sent.current = false
        setBusy(false)
        setConfirming(false)
      })
  }

  return (
    <>
      <Button onClick={props.onBack}>ارجع للعدّ</Button>
      <CountStats lines={draft.lines} />
      {uncounted > 0 ? (
        <p className={styles.notice} data-testid="uncounted">
          {uncounted} صنف لسه ما اتعدّش. رصيدهم هيفضل زي ما هو.
        </p>
      ) : null}
      {moved.size > 0 ? (
        <p className={styles.notice} data-testid="moved">
          {moved.size} صنف اتسجّل عليه حركة بعد ما اتعدّ، ومتعلّم تحت. لو الحركة كانت قبل العدّ، دوس
          على زرارها عشان الفرق يتحسب على رصيد دلوقتي.
        </p>
      ) : null}
      {!online || sync.kind !== 'synced' ? (
        <p className={styles.notice}>
          الجهاز ده لسه ما خلّصش مزامنة. لو فيه صرف أو استلام اتسجّل من جهاز تاني وما وصلش، الفرق
          ممكن يطلع غلط. الأحسن تستنى.
        </p>
      ) : null}
      {changes === 0 ? <p className={styles.match}>كل اللي اتعدّ مطابق للدفتر.</p> : null}
      {shown.length === 0 ? null : (
        <ul className={styles.diffs} aria-label="الفروق">
          {shown.map((l) => {
            const item = names.get(l.itemCode)
            const reason = l.reason ?? DEFAULT_COUNT_REASON
            const reasons = COUNT_REASONS.includes(reason)
              ? COUNT_REASONS
              : [...COUNT_REASONS, reason]
            return (
              <li key={l.itemCode}>
                <span className={styles.itemText}>
                  <b>{item?.nameAr ?? l.itemCode}</b>
                  <small>
                    <Bdi>{l.itemCode}</Bdi> · الدفتر <Bdi>{l.bookQty}</Bdi> · الفعلي {l.countedQty}
                    {moved.has(l.itemCode) ? (
                      <span className={styles.movedMark}> · اتحرك بعد العدّ</span>
                    ) : null}
                  </small>
                </span>
                <strong data-short={variance(l) < 0 ? 'true' : undefined}>
                  <Bdi>{signed(variance(l))}</Bdi>
                </strong>
                {variance(l) === 0 ? null : (
                  <label className={styles.reason}>
                    <span>السبب</span>
                    <select
                      aria-label={`سبب الفرق: ${item?.nameAr ?? l.itemCode}`}
                      value={reason}
                      onChange={(e) => props.onReason(l.itemCode, e.target.value)}
                    >
                      {reasons.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {moved.has(l.itemCode) ? (
                  <Button onClick={() => props.onRecount(l.itemCode, l.countedQty)}>
                    الحركة كانت قبل العدّ
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
      <footer className={styles.footer}>
        {error ? (
          <p className={styles.problem} role="alert">
            {error}
          </p>
        ) : null}
        <Button
          variant="seal"
          size="main"
          disabled={lines.length === 0 || busy}
          onClick={() => setConfirming(true)}
        >
          اعتماد
        </Button>
      </footer>
      <BottomSheet
        open={confirming}
        title="اعتماد الجرد"
        onClose={() => (busy ? undefined : setConfirming(false))}
      >
        <div className={styles.confirm}>
          <p>
            <b>{lines.length}</b> صنف اتعدّ، و<b>{changes}</b> رصيد هيتعدّل. بعد الاعتماد الجرد مش
            هيتعدّل، ولو طلع فيه غلط تقدر تلغيه.
          </p>
          <Button variant="seal" onClick={post} disabled={busy}>
            {busy ? 'جاري الاعتماد...' : 'أيوه، اعتمد الجرد'}
          </Button>
          <Button onClick={() => setConfirming(false)} disabled={busy}>
            لسه، ارجع
          </Button>
        </div>
      </BottomSheet>
    </>
  )
}
