import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MovementRow } from '../../domain/entry'
import { formatDay } from '../../domain/fieldInput'
import type { BatchProblem, BatchTotals, IssueDraft } from '../../domain/issue'
import { formatMoney } from '../../domain/money'
import { itemLabel, ltr } from '../../domain/itemLabel'
import { MOVEMENT_TYPES, type Item } from '../../domain/types'
import { isUnusualPieces, usualPieces } from '../../domain/unusual'
import { Bdi } from '../components/Bdi'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { CountTable } from '../components/CountTable'
import styles from './IssueReview.module.css'
import { buildIssueRows, sumQty } from './issueRows'

/** Requested items, pieces that leave, substitutes: what the batch amounts to. */
export function batchCounts(draft: IssueDraft) {
  return {
    items: draft.requested.length,
    pieces: sumQty(draft.issued),
    substitutes: new Set(
      draft.issued
        .filter((l) => l.forItemCode !== null)
        .map((l) => `${l.forItemCode}>${l.itemCode}`),
    ).size,
  }
}

/** A batch with no patient's permit is an ordinary one here: it is said, not warned about. */
const permitsText = (draft: IssueDraft): string =>
  draft.permits.length === 0 ? 'من غير إذن مريض' : `${draft.permits.length} إذن`

/** Requested value, issued value, the difference (FR-045). */
export function Totals({ totals }: { readonly totals: BatchTotals }) {
  const diff = totals.differenceMinor
  return (
    <div className={styles.sum} data-testid="totals" role="group" aria-label="ملخص القيمة">
      <div>
        <b>{formatMoney(totals.requestedMinor)}</b>
        <span>قيمة المطلوب (ج)</span>
      </div>
      <div>
        <b>{formatMoney(totals.issuedMinor)}</b>
        <span>قيمة اللي اتصرف (ج)</span>
      </div>
      <div className={diff === 0 ? styles.same : styles.off}>
        <b>
          <bdi dir="ltr">{formatMoney(diff)}</bdi>
        </b>
        <span>الفرق (ج)</span>
      </div>
    </div>
  )
}

/** FR-040 / US3-7: the permit numbers the batch is issued against. */
function PermitList({ permits }: { readonly permits: readonly string[] }) {
  if (permits.length === 0) return null
  return (
    <p className={styles.permits} data-testid="permits">
      أرقام الأذون:{' '}
      {permits.map((p) => (
        <span key={p} className={styles.permit}>
          <Bdi>{p}</Bdi>
        </span>
      ))}
    </p>
  )
}

export interface IssueRecordProps {
  readonly draft: IssueDraft
  readonly items: readonly Item[]
  readonly totals: BatchTotals
  /** Items whose lines go beyond the balance (empty for a posted batch). */
  readonly overdrawn: ReadonlySet<string>
}

/**
 * What the batch is, item by item: requested against issued, the substitutes under the item
 * they replace, the reasons, the counts and the values. The review and a posted batch share it.
 */
export function IssueRecord({ draft, items, totals, overdrawn }: IssueRecordProps) {
  const c = batchCounts(draft)
  const rows = buildIssueRows({ draft, items, overdrawn })
  return (
    <>
      <p className={styles.meta}>
        {draft.rep.trim() === '' ? 'من غير مندوب' : <b>{draft.rep}</b>} ·{' '}
        {formatDay(draft.businessDate)} · {permitsText(draft)}
      </p>
      <PermitList permits={draft.permits} />
      <CountTable
        caption="المطلوب قصاد اللي اتصرف"
        labels={{ requested: 'مطلوب', delivered: 'اتصرف' }}
        rows={rows}
      />
      <div className={styles.stats} data-testid="counts">
        <div>
          <b>{c.items}</b>
          <span>صنف مطلوب</span>
        </div>
        <div>
          <b>{c.pieces}</b>
          <span>قطعة خارجة</span>
        </div>
        <div>
          <b>{c.substitutes}</b>
          <span>بديل</span>
        </div>
      </div>
      <Totals totals={totals} />
    </>
  )
}

interface ConfirmProps {
  readonly open: boolean
  readonly draft: IssueDraft
  readonly totals: BatchTotals
  /** True from the first tap until the post settles: the buttons are off, so it posts once. */
  readonly busy: boolean
  readonly onConfirm: () => void
  readonly onClose: () => void
}

/** Posting cannot be undone: the sheet says what is about to leave before the one tap that posts. */
function ConfirmSheet({ open, draft, totals, busy, onConfirm, onClose }: ConfirmProps) {
  const c = batchCounts(draft)
  return (
    <BottomSheet
      open={open}
      title={`اعتماد دفعة ${draft.number}`}
      onClose={() => (busy ? undefined : onClose())}
    >
      <div className={styles.confirm}>
        <p className={styles.restate} data-testid="confirm-summary">
          <b>{c.items}</b> صنف · <b>{c.pieces}</b> قطعة · بقيمة{' '}
          <b>{formatMoney(totals.issuedMinor)}</b> ج
          {draft.rep.trim() !== '' ? <> للمندوب {draft.rep.trim()}</> : null} · {permitsText(draft)}
        </p>
        <p className={styles.warnNote}>
          بعد الاعتماد الدفعة مش هتتعدّل. لو طلع فيها غلط، إلغاؤها بيعمل حركات عكسية والأصلية بتفضل
          ظاهرة.
        </p>
        <Button variant="seal" onClick={onConfirm} disabled={busy}>
          {busy ? 'جاري الاعتماد...' : 'أيوه، اعتمد الدفعة'}
        </Button>
        <Button onClick={onClose} disabled={busy}>
          لسه، ارجع
        </Button>
      </div>
    </BottomSheet>
  )
}

/** Items of which many times more leave than ever did in one batch. */
function unusualLines(
  draft: IssueDraft,
  items: readonly Item[],
  movements: readonly MovementRow[],
): readonly string[] {
  const usual = usualPieces(movements, MOVEMENT_TYPES.ISSUE)
  const pieces = new Map<string, number>()
  for (const l of draft.issued) pieces.set(l.itemCode, (pieces.get(l.itemCode) ?? 0) + l.qty)
  return [...pieces].flatMap(([code, qty]) => {
    const most = usual.get(code)
    if (!isUnusualPieces(qty, most)) return []
    const item = items.find((i) => i.code === code)
    // The code too: two items can share a name and a size.
    const name = item ? `${itemLabel(item)} (${ltr(code)})` : ltr(code)
    return [`${name}: ${qty} قطعة، وأكبر صرف قبل كده ${most}. اتأكد من الرقم`]
  })
}

export interface IssueReviewProps extends IssueRecordProps {
  /** The journal, to tell a quantity far from the usual. */
  readonly movements: readonly MovementRow[]
  /** What blocks posting, from the domain validation. */
  readonly problems: readonly BatchProblem[]
  /** What the last post attempt was refused for. */
  readonly errors: readonly string[]
  readonly posting: boolean
  readonly onBack: () => void
  /** Settles when the post has been queued or refused. */
  readonly onPost: () => Promise<void>
  /** Said at the top: something of the batch the person should not post without having seen. */
  readonly note?: ReactNode
}

/**
 * Step 3, المراجعة: the whole batch as it will be posted, what still blocks it, and اعتماد. The
 * violet button opens a sheet that restates the batch; only its own button posts.
 */
export function IssueReview(props: IssueReviewProps) {
  const { draft, totals, problems, errors, posting, onBack, onPost } = props
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  // Set synchronously on the first tap: a second tap in the same frame sees it before React renders.
  const sent = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const unusual = useMemo(
    () => unusualLines(draft, props.items, props.movements),
    [draft, props.items, props.movements],
  )
  /** The warnings that were accepted: a changed number has to be accepted again. */
  const [accepted, setAccepted] = useState<string | null>(null)
  const unusualKey = unusual.join('\n')
  const unaccepted = unusual.length > 0 && accepted !== unusualKey
  const blocked = problems.length > 0 || unaccepted || posting
  // Another device's batch can change the usual while the sheet is open.
  if (confirming && unaccepted && !sending && !posting) setConfirming(false)

  // Coming from the items, the reader starts at the top of the review.
  useEffect(() => heading.current?.focus(), [])

  return (
    <div className={styles.review} data-testid="issue-review">
      <button type="button" className={styles.back} onClick={onBack} disabled={posting}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M6 3l5 5-5 5" />
        </svg>
        ارجع للأصناف
      </button>
      <h2 ref={heading} tabIndex={-1} className={styles.heading}>
        مراجعة الدفعة
      </h2>
      {props.note}
      <IssueRecord {...props} />

      {problems.length > 0 ? (
        <div className={styles.issues} data-testid="problems">
          <p>لازم يتصلّح قبل الاعتماد:</p>
          <ul aria-label="لسه ناقص">
            {problems.map((p, i) => (
              <li key={`${p.code}-${p.itemCode ?? 'h'}-${i}`}>{p.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {unusual.length > 0 ? (
        <div className={styles.unusual} data-testid="unusual">
          <ul aria-label="أرقام غريبة">
            {unusual.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
          <label>
            <input
              type="checkbox"
              checked={!unaccepted}
              onChange={(e) => setAccepted(e.target.checked ? unusualKey : null)}
            />
            الرقم صح وعايز أكمّل
          </label>
        </div>
      ) : null}
      {errors.length > 0 ? (
        <div className={styles.errors} role="alert">
          {errors.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      ) : null}

      <footer className={styles.footer}>
        <Button
          variant="seal"
          size="main"
          data-main
          disabled={blocked}
          onClick={() => setConfirming(true)}
        >
          {posting ? 'جاري الاعتماد...' : 'اعتماد'}
        </Button>
      </footer>

      <ConfirmSheet
        open={confirming}
        draft={draft}
        totals={totals}
        busy={sending || posting}
        onConfirm={() => {
          // The sheet's button is still there while it closes on a new warning.
          if (sent.current || unaccepted) return
          sent.current = true
          setSending(true)
          // The sheet stays open, its buttons off, until the post settles: then it closes, and a
          // refusal shows on the review.
          void onPost().finally(() => {
            sent.current = false
            setSending(false)
            setConfirming(false)
          })
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  )
}
