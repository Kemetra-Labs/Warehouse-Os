import { useMemo, useState } from 'react'
import type { CancelAttempt } from '../../data/posting'
import type { PostResult } from '../../data/posting'
import { formatDay } from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import {
  previewPost,
  priceChanged,
  receiptTotalMinor,
  type ExistingReceipt,
  type ReceiptDraft,
} from '../../domain/receipt'
import { isBlankDraft, lineDiff, patchLine, resolveLine } from '../../domain/receiptEdit'
import type { Item } from '../../domain/types'
import { Button } from '../components/Button'
import { CancelAction, CancelledNote, RECEIPT_NOUN } from '../components/CancelAction'
import { CountTable } from '../components/CountTable'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { PrintButton } from '../components/PrintButton'
import { ReasonSheet } from '../components/ReasonSheet'
import { Seal, type SealVariant } from '../components/Seal'
import { postedHaptic } from '../haptics'
import { ReceiveConfirmSheet } from './receive/ReceiveConfirmSheet'
import { ReceiveTopBar } from './receive/ReceiveTopBar'
import styles from './ReceiptReview.module.css'
import { buildReviewRows, type ReasonField } from './reviewRows'

/** A receipt that is already posted (or cancelled): shown read-only under its seal. */
export interface SealInfo {
  readonly variant: SealVariant
  /** The day it was posted, or cancelled, `YYYY-MM-DD`. */
  readonly day: string
  /** Why it was cancelled. */
  readonly reason?: string | null
}

export interface ReceiptReviewProps {
  readonly draft: ReceiptDraft
  readonly items: readonly Item[]
  readonly existing: readonly ExistingReceipt[]
  readonly selfId: string
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  readonly sealed: SealInfo | null
  readonly onChange: (draft: ReceiptDraft) => void
  readonly onBack: () => void
  readonly onPost: () => Promise<PostResult>
  /** Cancels the posted receipt. Without it a posted receipt has no cancel action. */
  readonly onCancel?: (reason: string) => Promise<CancelAttempt>
  /** Downloads the A4 print file of the posted (or cancelled) receipt. */
  readonly onPrint?: () => Promise<void>
  /** Shown after posting: leave the receipt for the home screen. */
  readonly onFinish?: () => void
  /** Shown after posting: start another receipt. */
  readonly onNew?: () => void
  /** The ✕ of the task bar; defaults to `onFinish`. */
  readonly onExit?: () => void
}

type Phase = { readonly kind: 'review' } | { readonly kind: 'posting' } | { readonly kind: 'done' }

interface ReasonTarget {
  readonly n: number
  readonly field: ReasonField
}

const SHORT_PRESETS = ['ناقص من المورد', 'تالف', 'لم يصل'] as const
const OVER_PRESETS = ['زيادة من المورد', 'الفاتورة مكتوبة غلط'] as const
const POST_FAILED = 'ما قدرناش نعتمد الإذن. جرّب تاني.'
const CANCEL_PRESETS = ['استلام بالغلط', 'الإذن اتكرر', 'الأصناف أو الكميات غلط'] as const
const CANCEL_SUMMARY =
  'هيتعمل عكس لكل صنف في الإذن والأرصدة هترجع. الحركات الأصلية هتفضل ظاهرة، والسعر بيرجع لو ما اتغيرش من استلام تاني.'

function counts(draft: ReceiptDraft) {
  return {
    pieces: draft.lines.reduce((sum, l) => sum + l.countedQty, 0),
    differing: draft.lines.filter((l) => l.invoicedQty > 0 && lineDiff(l) !== 0).length,
    unresolved: draft.lines.filter((l) => l.itemCode === null).length,
    prices: draft.lines.filter(priceChanged).length,
  }
}

/** Three big numbers (pieces, lines, value in pounds), then what changed or differs. */
function Summary({ draft }: { readonly draft: ReceiptDraft }) {
  const c = counts(draft)
  const notes = [
    `${c.prices} سعر اتحدّث`,
    c.differing > 0 ? `فرق في ${c.differing}` : '',
    c.unresolved > 0 ? `${c.unresolved} صنف مش معروف` : '',
  ].filter((n) => n !== '')
  return (
    <div className={styles.summary} data-testid="summary">
      <div className={styles.stats}>
        <div>
          <b>{c.pieces}</b>
          <span>قطعة</span>
        </div>
        <div>
          <b>{draft.lines.length}</b>
          <span>سطور</span>
        </div>
        <div>
          <b className={styles.money}>{formatMoney(receiptTotalMinor(draft.lines))}</b>
          <span>جنيه</span>
        </div>
      </div>
      <p className={styles.notes}>{notes.join(' · ')}</p>
    </div>
  )
}

function totals(draft: ReceiptDraft) {
  return {
    lines: draft.lines.length,
    pieces: draft.lines.reduce((sum, l) => sum + l.countedQty, 0),
    valueMinor: receiptTotalMinor(draft.lines),
  }
}

function BackIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6 3l5 5-5 5" />
    </svg>
  )
}

function reasonSummary(draft: ReceiptDraft, target: ReasonTarget | null): string | undefined {
  const line = target ? draft.lines.find((l) => l.n === target.n) : undefined
  if (!line || target?.field !== 'diffReason') return undefined
  const diff = lineDiff(line)
  return `الفاتورة ${line.invoicedQty} · اتعدّ ${line.countedQty} · الفرق ${Math.abs(diff)}`
}

/** The double-count review: fix what blocks posting, then اعتماد. A posted receipt is read-only. */
export function ReceiptReview(props: ReceiptReviewProps) {
  const { draft, items, existing, selfId, today, sealed, onChange } = props
  const [phase, setPhase] = useState<Phase>({ kind: 'review' })
  const [errors, setErrors] = useState<readonly string[]>([])
  /** The warnings the storekeeper accepted: a new or changed one has to be accepted again. */
  const [ackedWarnings, setAckedWarnings] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [reasonFor, setReasonFor] = useState<ReasonTarget | null>(null)
  const [resolveN, setResolveN] = useState<number | null>(null)
  // Set once this screen cancels the receipt: the editor keeps its own copy from a one-time load.
  const [cancelledNow, setCancelledNow] = useState<string | null>(null)

  const done = phase.kind === 'done'
  const readOnly = sealed !== null || done
  const sealInfo: SealInfo | null =
    cancelledNow !== null
      ? { variant: 'cancelled', day: today, reason: cancelledNow }
      : (sealed ?? (done ? { variant: 'posted', day: today } : null))
  const canCancel = props.onCancel !== undefined && sealInfo?.variant === 'posted'
  /** Posted on this screen just now (not cancelled since): offer print, a new receipt, home. */
  const justPosted = done && cancelledNow === null

  const { issues, warnings } = useMemo(
    () => previewPost(draft, { today, existing, selfId, items }),
    [draft, today, existing, selfId, items],
  )

  const warningsKey = JSON.stringify(warnings.map((w) => [w.kind, w.line, w.message]))
  const ack = ackedWarnings === warningsKey

  const rows = buildReviewRows(draft.lines, items, {
    businessDate: draft.businessDate,
    readOnly,
    actions: {
      onResolve: setResolveN,
      onReason: (n, field) => setReasonFor({ n, field }),
    },
  })

  const post = async (): Promise<void> => {
    setPhase({ kind: 'posting' })
    setErrors([])
    try {
      const result = await props.onPost()
      setConfirming(false)
      if (result.ok) {
        postedHaptic()
        return setPhase({ kind: 'done' })
      }
      setErrors(result.issues.map((i) => i.message))
    } catch {
      setConfirming(false)
      setErrors([POST_FAILED])
    }
    setPhase({ kind: 'review' })
  }

  const saveReason = (reason: string): void => {
    if (reasonFor) onChange(patchLine(draft, reasonFor.n, { [reasonFor.field]: reason }))
    setReasonFor(null)
  }

  const pickItem = (item: Item): void => {
    const line = draft.lines.find((l) => l.n === resolveN)
    if (line) onChange(patchLine(draft, line.n, resolveLine(line, item)))
    setResolveN(null)
  }

  const blocked = issues.length > 0 || (warnings.length > 0 && !ack) || phase.kind === 'posting'
  const docNumber = draft.deliveryNo.trim() === '' ? 'استلام' : `إذن ${draft.deliveryNo.trim()}`

  const exit = props.onExit ?? props.onFinish ?? (() => undefined)
  const sum = totals(draft)

  return (
    <section data-column="work" className={styles.screen} aria-labelledby="receive-title">
      <ReceiveTopBar
        step={readOnly ? 3 : 2}
        title={readOnly ? 'إذن استلام' : 'مراجعة الإذن'}
        onExit={exit}
        savedAsDraft={!readOnly && !isBlankDraft(draft)}
      />
      {readOnly || phase.kind === 'posting' ? null : (
        <button type="button" className={styles.back} onClick={props.onBack}>
          <BackIcon />
          ارجع للعدّ
        </button>
      )}
      <header className={styles.head}>
        <div>
          <p className={styles.meta}>
            {draft.supplier || 'من غير شركة'} · فاتورة {draft.invoiceNo || '—'} ·{' '}
            {formatDay(draft.businessDate)}
          </p>
        </div>
        {sealInfo ? (
          <Seal variant={sealInfo.variant} date={formatDay(sealInfo.day)} docNumber={docNumber} />
        ) : null}
      </header>

      <CountTable
        caption="الفاتورة قصاد اللي اتعدّ"
        labels={{ requested: 'الفاتورة', delivered: 'اتعدّ' }}
        rows={rows}
      />
      <Summary draft={draft} />

      {readOnly ? null : (
        <>
          {issues.length > 0 ? (
            <ul className={styles.issues} aria-label="لسه ناقص">
              {issues.map((issue, i) => (
                <li key={`${issue.code}-${issue.line ?? 'h'}-${i}`}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
          {warnings.length > 0 ? (
            <div className={styles.warnings}>
              <ul>
                {warnings.map((w) => (
                  <li key={`${w.kind}-${w.line}`}>{w.message}</li>
                ))}
              </ul>
              <label className={styles.ack}>
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAckedWarnings(e.target.checked ? warningsKey : null)}
                />
                فاهم التنبيهات وعايز أكمّل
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
          {phase.kind === 'posting' ? (
            <p className={styles.posting} role="status">
              جاري الاعتماد...
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="seal"
              size="main"
              disabled={blocked}
              onClick={() => setConfirming(true)}
            >
              اعتماد
            </Button>
          </div>
          <ReceiveConfirmSheet
            open={confirming}
            lines={sum.lines}
            pieces={sum.pieces}
            valueMinor={sum.valueMinor}
            busy={phase.kind === 'posting'}
            onConfirm={() => void post()}
            onClose={() => setConfirming(false)}
          />
        </>
      )}

      {sealInfo?.variant === 'cancelled' ? (
        <CancelledNote noun={RECEIPT_NOUN} reason={sealInfo.reason ?? null} />
      ) : null}
      {sealInfo && props.onPrint && !justPosted ? <PrintButton run={props.onPrint} /> : null}
      {canCancel && props.onCancel ? (
        <CancelAction
          noun={RECEIPT_NOUN}
          presets={CANCEL_PRESETS}
          summary={CANCEL_SUMMARY}
          onCancel={props.onCancel}
          onCancelled={setCancelledNow}
        />
      ) : null}

      {justPosted ? (
        <div className={styles.done} role="status" data-testid="posted">
          <p>
            الإذن اتعتمد: {sum.lines} سطور · {sum.pieces} قطعة. لو النت مش موجود هيتبعت أول ما يرجع.
          </p>
          {props.onPrint ? <PrintButton run={props.onPrint} label="اطبع إذن الاستلام" /> : null}
          {props.onFinish ? <Button onClick={props.onFinish}>الرئيسية</Button> : null}
        </div>
      ) : null}
      {justPosted && props.onNew ? (
        <div className={styles.actions}>
          <Button variant="primary" size="main" onClick={props.onNew}>
            استلام جديد
          </Button>
        </div>
      ) : null}

      <ReasonSheet
        open={reasonFor !== null}
        title={reasonFor?.field === 'expiredReason' ? 'ملاحظة الصلاحية' : 'سبب الفرق'}
        summary={reasonSummary(draft, reasonFor)}
        presets={reasonPresets(draft, reasonFor)}
        initial={reasonInitial(draft, reasonFor)}
        onSave={saveReason}
        onClose={() => setReasonFor(null)}
      />
      <ItemPickerSheet
        open={resolveN !== null}
        title="الباركود مش معروف"
        note="اختار الصنف اللي الباركود ده بتاعه. هيتربط بعد الاعتماد، والمرة الجاية يتعرف لوحده."
        items={items}
        onPick={pickItem}
        onClose={() => setResolveN(null)}
      />
    </section>
  )
}

/** A shortage is never offered "the supplier sent more", nor the other way round. */
function reasonPresets(draft: ReceiptDraft, target: ReasonTarget | null): readonly string[] {
  if (target?.field !== 'diffReason') return []
  const line = draft.lines.find((l) => l.n === target.n)
  return line && lineDiff(line) > 0 ? OVER_PRESETS : SHORT_PRESETS
}

function reasonInitial(draft: ReceiptDraft, target: ReasonTarget | null): string {
  const line = target ? draft.lines.find((l) => l.n === target.n) : undefined
  return (target && line ? line[target.field] : null) ?? ''
}
