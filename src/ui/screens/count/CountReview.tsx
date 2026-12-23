import { useRef, useState } from 'react'
import { useOnline } from '../../../app/useOnline'
import type { ItemRow } from '../../../data/deriveLedger'
import { useSyncState } from '../../../data/sync'
import {
  COUNT_REASONS,
  countSummary,
  DEFAULT_COUNT_REASON,
  variance,
  type CountDraft,
} from '../../../domain/count'
import type { CheckedLine, CountAnswer, CountQuestion } from '../../../domain/countCheck'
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

interface QuestionProps {
  readonly question: CountQuestion
  readonly onAnswer: (key: string, answer: CountAnswer) => void
  /** Takes the count of this item away, to be counted again. */
  readonly onClear: () => void
}

/** What only the storekeeper knows: whether the book was put right, or the goods changed. */
function Question({ question, onAnswer, onClear }: QuestionProps) {
  if (question.kind === 'unclear') {
    return (
      <div className={styles.question}>
        <p>الصنف ده اتسجّل عليه جرد تاني أو حركات كتير بعد ما اتعدّ، والفرق ما بقاش مؤكد.</p>
        <Button onClick={onClear}>هعدّه تاني</Button>
      </div>
    )
  }
  const { key, qty } = question
  if (question.loan) {
    return (
      <div className={styles.question}>
        <p>
          اتلغى إذن سلف <Bdi>{signed(qty)}</Bdi> من الصنف ده بعد ما اتعدّ. حصل إيه؟
        </p>
        <Button onClick={() => onAnswer(key, 'book')}>
          اتكتب غلط، والبضاعة ما اتحركتش من الرف
        </Button>
        <Button onClick={() => onAnswer(key, 'stock')}>البضاعة اتحركت فعلاً بعد العدّ</Button>
      </div>
    )
  }
  if (question.returnCancel) {
    return (
      <div className={styles.question}>
        <p>
          اتلغى مرتجع للشركة <Bdi>{signed(qty)}</Bdi> من الصنف ده بعد ما اتعدّ. حصل إيه؟
        </p>
        <Button onClick={() => onAnswer(key, 'book')}>اتكتب غلط، والبضاعة ما خرجتش من الرف</Button>
        <Button onClick={() => onAnswer(key, 'stock')}>البضاعة رجعت للرف بعد العدّ</Button>
      </div>
    )
  }
  return (
    <div className={styles.question}>
      <p>
        اتسجّلت تسوية <Bdi>{signed(qty)}</Bdi> على الصنف ده بعد ما اتعدّ. كانت إيه؟
      </p>
      <Button onClick={() => onAnswer(key, 'book')}>تصليح لغلط في الدفتر</Button>
      <Button onClick={() => onAnswer(key, 'stock')}>البضاعة نفسها اتغيرت بعد العدّ</Button>
    </div>
  )
}

export interface CountReviewProps {
  /** What was counted, held against what the ledger wrote since. */
  readonly checked: readonly CheckedLine[]
  readonly rows: readonly ItemRow[]
  /** Receipts and issue batches started and not posted. */
  readonly openDocs: number
  readonly onAnswer: (key: string, answer: CountAnswer) => void
  readonly onReason: (itemCode: string, reason: string) => void
  /** Holds what was counted of an item against its balance of now; null leaves it uncounted. */
  readonly onRecount: (itemCode: string, qty: number | null) => void
  readonly onBack: () => void
  /** Settles when the count is queued; resolves to why it was refused, or null. */
  readonly onPost: () => Promise<string | null>
}

/** The differences, each with its reason, and what was not counted; then اعتماد. */
export function CountReview(props: CountReviewProps) {
  const { checked, rows, openDocs } = props
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sent = useRef(false)
  const online = useOnline()
  const sync = useSyncState()

  const names = new Map(rows.map((r) => [r.item.code, r.item]))
  const lines = checked.map((c) => c.line)
  const moved = checked.filter((c) => c.moved && !c.question).length
  const corrected = checked.filter((c) => c.corrected !== 0).length
  const questions = checked.filter((c) => c.question).length
  const changes = lines.filter((l) => variance(l) !== 0).length
  const page = (c: CheckedLine): number => names.get(c.line.itemCode)?.page ?? 0
  const shown = checked
    .filter((c) => variance(c.line) !== 0 || c.moved || c.corrected !== 0 || c.question)
    // What must be answered comes first.
    .sort((a, b) => Number(!a.question) - Number(!b.question) || page(a) - page(b))
  const counted = new Set(lines.map((l) => l.itemCode))
  const uncounted = rows.filter((r) => !counted.has(r.item.code)).length

  const post = (): void => {
    // A question may have come from the other device while the sheet was open.
    if (sent.current || questions > 0) return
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
      <CountStats lines={lines} />
      {uncounted > 0 ? (
        <p className={styles.notice} data-testid="uncounted">
          {uncounted} صنف لسه ما اتعدّش. رصيدهم هيفضل زي ما هو.
        </p>
      ) : null}
      {questions > 0 ? (
        <p className={styles.notice} role="status" data-testid="questions">
          {questions} صنف رصيدهم اتغير بعد ما اتعدّوا، ومحتاجين إجابة منك تحت قبل الاعتماد.
        </p>
      ) : null}
      {corrected > 0 ? (
        <p className={styles.notice} data-testid="corrected">
          {corrected} صنف رصيدهم في الدفتر اتصلّح بعد ما اتعدّوا (جرد تاني أو إلغاء مستند). الفرق
          هنا محسوب على الرصيد بعد التصليح.
        </p>
      ) : null}
      {openDocs > 0 ? (
        <p className={styles.notice} data-testid="open-docs">
          فيه {openDocs} مستند صرف أو استلام لسه ما اتعتمدش. لو بضاعته اتحركت قبل العدّ، اعتمده
          الأول عشان ما يطلعش فرق.
        </p>
      ) : null}
      {moved > 0 ? (
        <p className={styles.notice} data-testid="moved">
          {moved} صنف اتسجّل عليه حركة بعد ما اتعدّ، ومتعلّم تحت. لو الحركة كانت قبل العدّ، دوس على
          زرارها عشان الفرق يتحسب على رصيد دلوقتي.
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
          {shown.map(({ line: l, moved: goods, corrected: fixed, question }) => {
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
                    {fixed === 0 ? null : ' · الدفتر اتصلّح بعد العدّ'}
                    {goods && !question ? (
                      <span className={styles.movedMark}> · اتحرك بعد العدّ</span>
                    ) : null}
                  </small>
                </span>
                <strong data-short={variance(l) < 0 ? 'true' : undefined}>
                  <Bdi>{signed(variance(l))}</Bdi>
                </strong>
                {variance(l) === 0 || question ? null : (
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
                {question ? (
                  <Question
                    question={question}
                    onAnswer={props.onAnswer}
                    onClear={() => props.onRecount(l.itemCode, null)}
                  />
                ) : goods ? (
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
          disabled={lines.length === 0 || questions > 0 || busy}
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
          <Button variant="seal" onClick={post} disabled={busy || questions > 0}>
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
