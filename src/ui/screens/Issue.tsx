import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CancelAttempt, IssuePostResult } from '../../data/posting'
import { countOf } from '../../domain/arabicCount'
import { formatDay } from '../../domain/fieldInput'
import {
  coverage,
  draftTotals,
  validateForPost,
  type BatchTotals,
  type IssueDraft,
} from '../../domain/issue'
import {
  addPermit,
  addSubstitute,
  isBlankIssueDraft,
  issueNegative,
  parsePermit,
  removeRequested,
  removeSubstitute,
  restoreRequested,
  setItemReason,
  setRequestedQty,
} from '../../domain/issueEdit'
import { availableOf, balanceOf, linesNeedingReason, type StockView } from '../../domain/issueStock'
import type { MovementRow } from '../../domain/entry'
import { formatMoney } from '../../domain/money'
import { classify } from '../../domain/search'
import type { Item } from '../../domain/types'
import type { ScanSource } from '../../scan/types'
import { Button } from '../components/Button'
import { BATCH_NOUN, CancelAction, CancelledNote, CorrectAction } from '../components/CancelAction'
import { DeleteDraft } from '../components/DeleteDraft'
import { itemLabel, ltr } from '../../domain/itemLabel'
import { PrintButton } from '../components/PrintButton'
import { ReasonSheet } from '../components/ReasonSheet'
import { Seal } from '../components/Seal'
import { TaskBar } from '../components/TaskBar'
import { UndoBar } from '../components/UndoBar'
import { WorkSplit, type SummaryRow } from '../components/WorkSplit'
import { postedHaptic } from '../haptics'
import styles from './Issue.module.css'
import { IssueAdd } from './IssueAdd'
import { IssueHeader, IssueHeaderChip } from './IssueHeader'
import { IssueItemCard, IssueTableHead, type IssueItemActions } from './IssueItemCard'
import { batchCounts, IssueRecord, IssueReview } from './IssueReview'
import { useDesk } from './movements/useWide'
import { PaperButton } from './PermitPaper'
import { SubstituteSheet } from './SubstituteSheet'
import type { IssueSeal, SealedBatch } from './useIssueLoad'
import { useIssueRequest } from './useIssueRequest'
import { KitsButton, type KitsControl } from './KitsSheet'
import { addKit, removeKit, type Kit } from '../../domain/kits'

export interface IssueProps {
  readonly draft: IssueDraft
  readonly items: readonly Item[]
  readonly stock: StockView
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  /** A batch that is already posted (or cancelled): shown read-only under its seal. */
  readonly sealed: SealedBatch | null
  /** Another batch (made on another device while offline) has the same number (R10). */
  readonly duplicateNumber?: boolean
  readonly onChange: (draft: IssueDraft) => void
  readonly onPost: (draft: IssueDraft) => Promise<IssuePostResult>
  /** Cancels the posted batch. Without it a posted batch has no cancel action. */
  readonly onCancel?: (reason: string) => Promise<CancelAttempt>
  /** Downloads the posted (or cancelled) batch as an Excel file. */
  readonly onPrint?: () => Promise<void>
  /** The posted batch as it prints, or null while it is still loading. Without it: no printing. */
  readonly paper?: ReactNode
  /** What came back of the posted batch, and the way to record more. */
  readonly returns?: ReactNode
  /** The photos of its signed paper. */
  readonly signed?: ReactNode
  /** The ✕ of the task bar: leave the batch (a draft stays saved). */
  readonly onExit?: () => void
  /** Deletes the draft for good and leaves. Without it: no such button. */
  readonly onDelete?: () => void
  /** The store holds this draft, even if it was emptied since. */
  readonly stored?: boolean
  /** Permits an earlier posted batch already served: a warning, never a block. */
  readonly servedBefore?: readonly { readonly permit: string; readonly batch: number }[]
  /** Representatives already written on batches. */
  readonly reps?: readonly string[]
  /** The journal, to tell a quantity far from what the item usually goes out in. */
  readonly movements: readonly MovementRow[]
  /** The kits kept, to add or to make. Without it: no button. */
  readonly kits?: KitsControl
  /** The step, when the address holds it (so the phone's back goes review → items, not home). */
  readonly step?: View
  readonly onStep?: (step: View) => void
  /** Shown after posting: go home. */
  readonly onFinish?: () => void
  /** Opens a new draft with what this cancelled batch had. Without it: no such button. */
  readonly onCorrect?: () => void
  /** The camera that reads barcodes onto the batch. Tests pass a fake. */
  readonly scanSource?: ScanSource
  /** Shown after posting: start the next batch. */
  readonly onNewBatch?: () => void
}

type View = 'items' | 'review'

type Phase =
  | { readonly kind: 'edit' }
  | { readonly kind: 'posting' }
  | { readonly kind: 'done'; readonly totals: BatchTotals }

const NEGATIVE_PRESETS = ['حالة مستعجلة', 'الرصيد على الورق غلط', 'هتتسوّى بعد الجرد'] as const
const POST_FAILED = 'ما قدرناش نعتمد الدفعة. جرّب تاني.'
const CANCEL_PRESETS = ['اتصرفت للمندوب الغلط', 'الدفعة اتكررت', 'الأصناف أو الكميات غلط'] as const
const CANCEL_SUMMARY = 'هيتعمل عكس لكل صنف في الدفعة والأرصدة هترجع. الحركات الأصلية هتفضل ظاهرة.'
const STEPS = ['المندوب', 'الأصناف', 'المراجعة', 'الاعتماد'] as const
const NO_OVERDRAW: ReadonlySet<string> = new Set()

/** The item codes that have at least one line beyond the balance. */
function overdrawnItems(draft: IssueDraft, stock: StockView): Set<string> {
  const lines = linesNeedingReason(draft.issued, stock)
  return new Set(draft.issued.filter((l) => lines.has(l.n)).map((l) => l.itemCode))
}

/** What the batch amounts to so far, for the panel beside the laptop's table. */
function summaryRows(draft: IssueDraft, totals: BatchTotals, beyond: number): SummaryRow[] {
  const c = batchCounts(draft)
  const short = coverage(draft).filter((r) => r.shortQty > 0).length
  return [
    { label: 'أصناف مطلوبة', value: c.items },
    { label: 'قطع هتخرج', value: c.pieces },
    ...(c.substitutes > 0 ? [{ label: 'بدايل', value: c.substitutes }] : []),
    ...(short > 0 ? [{ label: 'أصناف ناقصة', value: short, tone: 'short' as const }] : []),
    ...(beyond > 0 ? [{ label: 'أكتر من الرصيد', value: beyond, tone: 'attn' as const }] : []),
    { label: 'القيمة (ج)', value: formatMoney(totals.issuedMinor) },
  ]
}

/** The hand is in a field already: a layout that changes under it must not move it. */
const isTyping = (): boolean => document.activeElement instanceof HTMLInputElement

interface Removed {
  readonly code: string
  readonly before: IssueDraft
  readonly key: number
}

interface Added {
  readonly kit: Kit
  readonly before: IssueDraft
  /** The items as the kit left them: "تراجع" is offered only while nothing else has changed. */
  readonly after: string
  readonly key: number
}

interface LeftOut {
  readonly kit: string
  readonly codes: readonly string[]
}

const itemsOf = (draft: IssueDraft): string => JSON.stringify([draft.requested, draft.issued])

interface SealedViewProps {
  readonly props: IssueProps
  readonly seal: IssueSeal
  readonly totals: BatchTotals
  readonly justPosted: boolean
  readonly onCancelled: (reason: string) => void
}

/** A posted (or cancelled) batch: the seal, the record, print, cancel; after posting, what next. */
function SealedView({ props, seal, totals, justPosted, onCancelled }: SealedViewProps) {
  const { draft, items } = props
  const canCancel = props.onCancel !== undefined && seal.variant === 'posted'
  const printing = props.paper !== undefined
  /** Posted a moment ago: printing is the next step, so it takes the thumb zone. */
  const next = justPosted && seal.variant === 'posted'
  return (
    <>
      <div className={styles.sealRow}>
        {next ? (
          <p className={styles.done} role="status">
            الدفعة اتعتمدت. لو النت مش موجود هتتبعت أول ما يرجع.
          </p>
        ) : (
          <p className={styles.kind}>دفعة صرف</p>
        )}
        <Seal
          variant={seal.variant}
          date={formatDay(seal.day)}
          docNumber={`دفعة ${draft.number}`}
        />
      </div>
      {seal.variant === 'cancelled' ? (
        <>
          <CancelledNote noun={BATCH_NOUN} reason={seal.reason ?? null} />
          {props.onCorrect ? <CorrectAction onCorrect={props.onCorrect} /> : null}
        </>
      ) : null}
      <IssueRecord draft={draft} items={items} totals={totals} overdrawn={NO_OVERDRAW} />
      {printing && !next ? <PaperButton ready={props.paper !== null} /> : null}
      {props.onPrint ? <PrintButton run={props.onPrint} label="نزّل ملف إكسيل" /> : null}
      {props.signed}
      {props.returns}
      {canCancel && props.onCancel ? (
        <CancelAction
          noun={BATCH_NOUN}
          presets={CANCEL_PRESETS}
          summary={CANCEL_SUMMARY}
          onCancel={props.onCancel}
          onCancelled={onCancelled}
        />
      ) : null}
      {justPosted ? (
        <footer className={styles.footer}>
          {printing && next ? (
            <PaperButton ready={props.paper !== null} variant="primary" size="main" />
          ) : null}
          <div className={styles.after}>
            {props.onNewBatch ? <Button onClick={props.onNewBatch}>دفعة جديدة</Button> : null}
            {props.onFinish ? <Button onClick={props.onFinish}>الرئيسية</Button> : null}
          </div>
        </footer>
      ) : null}
      {props.paper}
    </>
  )
}

/**
 * Issuing to the representative as one focused task: المندوب والأذون ← الأصناف ← المراجعة ←
 * الاعتماد. The items step only ever goes on to the review ("راجع"); posting is on the review,
 * behind a confirm sheet, since a posted batch can only be cancelled, never edited.
 */
export function Issue(props: IssueProps) {
  const { draft, items, stock, today, sealed, onChange } = props
  const [ownView, setOwnView] = useState<View>('items')
  // An address that says "review" over an empty batch (a reload of a new one) shows the items.
  const view: View =
    (props.step ?? ownView) === 'review' && draft.requested.length > 0 ? 'review' : 'items'
  const setView = props.onStep ?? setOwnView
  const [permitText, setPermitText] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' })
  // A new, empty batch opens on its details; one that has them opens on its items.
  const [detailsOpen, setDetailsOpen] = useState(() => isBlankIssueDraft(draft))
  const [errors, setErrors] = useState<readonly string[]>([])
  const [substituteFor, setSubstituteFor] = useState<string | null>(null)
  const [reasonFor, setReasonFor] = useState<string | null>(null)
  /** The item removed last and the batch before it, with "تراجع" for a few seconds. */
  const [removed, setRemoved] = useState<Removed | null>(null)
  /** The kit added last and the batch before it, with "تراجع" for a few seconds. */
  const [added, setAdded] = useState<Added | null>(null)
  /** Items of a kit that could not be added: said until the person has seen it. */
  const [leftOut, setLeftOut] = useState<LeftOut | null>(null)
  // Set once this screen cancels the batch: the editor keeps its own copy from a one-time load.
  const [cancelledNow, setCancelledNow] = useState<string | null>(null)

  const desk = useDesk()
  const search = useRef<HTMLInputElement>(null)
  const toSearch = (): void => search.current?.focus({ preventScroll: true })
  const adding = sealed === null && phase.kind === 'edit' && view === 'items' && !detailsOpen
  // On a laptop the keyboard does the work: the page number, Enter, the quantity, Enter, the next.
  useEffect(() => {
    if (desk && adding && !isTyping()) search.current?.focus({ preventScroll: true })
  }, [desk, adding])

  const flow = useIssueRequest({ draft, items, stock, onChange, typing: desk })
  const list = useRef<HTMLUListElement>(null)
  const { typed } = flow
  useEffect(() => {
    if (typed === null) return
    const qty = list.current?.querySelector<HTMLInputElement>(`[data-code="${typed.code}"] input`)
    qty?.focus({ preventScroll: true })
    qty?.select()
  }, [typed])

  // Left some other way than ✕ (the rail, the phone's back): a typed permit goes along with the batch.
  const leaving = useRef(() => undefined as void)
  useEffect(() => {
    leaving.current = () => {
      if (phase.kind !== 'edit' || sealed !== null || parsePermit(permitText) === null) return
      onChange(addPermit(draft, permitText))
    }
  })
  useEffect(() => () => leaving.current(), [])

  const readOnly = sealed !== null || phase.kind === 'done'
  const itemOf = (code: string | null): Item | null => items.find((i) => i.code === code) ?? null
  const priceOf = (code: string): number => itemOf(code)?.priceMinor ?? 0

  const problems = useMemo(
    () => (readOnly ? [] : validateForPost(draft, { today, stock })),
    [readOnly, draft, today, stock],
  )
  const overdrawn = useMemo(
    () => (readOnly ? NO_OVERDRAW : overdrawnItems(draft, stock)),
    [readOnly, draft, stock],
  )
  const rows = useMemo(() => coverage(draft), [draft])

  const seal: IssueSeal | null =
    cancelledNow !== null
      ? { variant: 'cancelled', day: today, reason: cancelledNow }
      : (sealed?.seal ?? (phase.kind === 'done' ? { variant: 'posted', day: today } : null))

  const title = `صرف · دفعة ${draft.number}`

  if (seal) {
    const totals = sealed?.totals ?? (phase.kind === 'done' ? phase.totals : null)
    return (
      <section data-column="work" className={styles.screen} aria-labelledby="issue-title">
        <TaskBar
          titleId="issue-title"
          title={title}
          sub={draft.rep.trim()}
          steps={STEPS}
          stepsLabel="خطوات الصرف"
          step={sealed === null ? 3 : null}
          saved={false}
          onExit={props.onExit}
        />
        {props.duplicateNumber ? <DuplicateWarning number={draft.number} /> : null}
        <SealedView
          props={props}
          seal={seal}
          totals={totals ?? draftTotals(draft, priceOf)}
          justPosted={sealed === null}
          onCancelled={setCancelledNow}
        />
      </section>
    )
  }

  const edit = (next: IssueDraft): void => onChange(next)
  /** The batch with the typed permit on it; null when the text is not a permit number. */
  const withTypedPermit = (): IssueDraft | null => {
    if (permitText.trim() === '') return draft
    return parsePermit(permitText) === null ? null : addPermit(draft, permitText)
  }
  /** Closes the details, adding a typed permit. A bad one keeps them open: it is never dropped. */
  const closeDetails = (): boolean => {
    const next = withTypedPermit()
    if (next === null) {
      setDetailsOpen(true)
      return false
    }
    if (next !== draft) edit(next)
    setPermitText('')
    setDetailsOpen(false)
    return true
  }
  const exit = (): void => {
    const next = withTypedPermit()
    if (next !== null && next !== draft) edit(next)
    props.onExit?.()
  }
  const actions: IssueItemActions = {
    onQty: (code, qty) => edit(setRequestedQty(draft, code, qty, stock)),
    onQtyValid: flow.setQtyValid,
    onRemove: (code) => {
      flow.setQtyValid(code, true)
      setAdded(null)
      setRemoved((last) => ({ code, before: draft, key: (last?.key ?? 0) + 1 }))
      edit(removeRequested(draft, code))
      if (desk) toSearch()
    },
    onSubstitute: setSubstituteFor,
    onReason: setReasonFor,
    onDropSubstitute: (forCode, subCode) => edit(removeSubstitute(draft, forCode, subCode, stock)),
  }

  const takeKit = (kit: Kit): void => {
    const { draft: next, missing } = addKit(draft, kit, items, stock)
    setRemoved(null)
    setLeftOut(missing.length > 0 ? { kit: kit.name, codes: missing } : null)
    if (next === draft) return setAdded(null)
    setAdded((last) => ({ kit, before: draft, after: itemsOf(next), key: (last?.key ?? 0) + 1 }))
    edit(next)
  }

  const leftOutNote = leftOut ? (
    <div className={styles.warning} role="status" data-testid="kit-left-out">
      <p>
        من طقم «{leftOut.kit}» أصناف مبقتش موجودة وما اتضافتش: {leftOut.codes.map(ltr).join('، ')}
      </p>
      <Button onClick={() => setLeftOut(null)}>تمام</Button>
    </div>
  ) : null

  const post = async (): Promise<void> => {
    const batch = draft
    setPhase({ kind: 'posting' })
    setErrors([])
    try {
      const result = await props.onPost(batch)
      if (result.ok) {
        postedHaptic()
        return setPhase({ kind: 'done', totals: draftTotals(batch, priceOf) })
      }
      setErrors(result.problems.map((p) => p.message))
    } catch {
      setErrors([POST_FAILED])
    }
    setPhase({ kind: 'edit' })
  }

  const saveReason = (reason: string): void => {
    const short = rows.find((c) => c.itemCode === reasonFor && c.shortQty > 0)
    if (reasonFor) {
      edit(
        short
          ? issueNegative(draft, reasonFor, reason, stock)
          : setItemReason(draft, reasonFor, reason),
      )
    }
    setReasonFor(null)
  }

  const badQty = rows.filter((r) => flow.badQty.has(r.itemCode))
  const canReview = rows.length > 0 && badQty.length === 0
  const subTarget = itemOf(substituteFor)
  const subShort = rows.find((c) => c.itemCode === substituteFor)?.shortQty ?? 0
  const reasonItem = itemOf(reasonFor)
  const removedItem = itemOf(removed?.code ?? null)
  // Under the form while the details are open; docked in the task bar once they are closed.
  const add = (
    <IssueAdd
      items={items}
      flow={flow}
      balanceOf={(code) => balanceOf(stock, code)}
      inputRef={search}
      requestedOf={(code) => rows.find((r) => r.itemCode === code)?.requestedQty ?? 0}
      docked={!detailsOpen}
      scanSource={props.scanSource}
    />
  )
  const requested = (
    <ul ref={list} className={desk ? styles.rows : styles.list} aria-label="الأصناف المطلوبة">
      {rows.map((row) => (
        <IssueItemCard
          key={row.itemCode}
          row={row}
          draft={draft}
          items={items}
          balance={balanceOf(stock, row.itemCode)}
          overdrawn={overdrawn}
          last={flow.lastAdded === row.itemCode}
          desk={desk}
          onQtyEnter={desk ? toSearch : undefined}
          onBarcode={(text) => {
            flow.onSearch(classify(text))
            toSearch()
          }}
          actions={actions}
        />
      ))}
    </ul>
  )

  const next = (
    <>
      {removed ? (
        <UndoBar
          key={removed.key}
          text={`اتمسح: ${removedItem ? itemLabel(removedItem) : removed.code}`}
          onUndo={() => {
            setRemoved(null)
            edit(restoreRequested(draft, removed.before, removed.code, stock))
          }}
          onClose={() => setRemoved(null)}
        />
      ) : null}
      {added && added.after === itemsOf(draft) ? (
        <UndoBar
          key={`kit-${added.key}`}
          text={`اتضاف «${added.kit.name}»`}
          onUndo={() => {
            setAdded(null)
            setLeftOut(null)
            edit(removeKit(draft, added.before, added.kit, stock))
          }}
          onClose={() => setAdded(null)}
        />
      ) : null}
      {badQty.length > 0 ? (
        <p className={styles.blocked} role="status">
          كمّل الكمية: رقم صحيح، 1 أو أكتر.
        </p>
      ) : null}
      <Button
        variant="primary"
        size="main"
        data-main
        disabled={!canReview}
        onClick={() => {
          setRemoved(null)
          setAdded(null)
          if (closeDetails()) setView('review')
        }}
      >
        راجع
        {rows.length > 0 ? (
          <span className={styles.count}> · {countOf(rows.length, 'item')}</span>
        ) : null}
      </Button>
    </>
  )

  return (
    <section
      data-column={view === 'items' ? 'desk' : 'work'}
      className={styles.screen}
      aria-labelledby="issue-title"
    >
      <WorkSplit
        action={view === 'items' ? next : null}
        summary={{
          title: 'ملخص الدفعة',
          rows: summaryRows(draft, draftTotals(draft, priceOf), overdrawn.size),
        }}
      >
        <TaskBar
          titleId="issue-title"
          title={title}
          sub={
            view === 'review' ? (
              draft.rep.trim()
            ) : detailsOpen ? null : (
              <IssueHeaderChip draft={draft} onEdit={() => setDetailsOpen(true)} />
            )
          }
          steps={STEPS}
          stepsLabel="خطوات الصرف"
          step={view === 'review' ? 2 : detailsOpen ? 0 : 1}
          saved={!isBlankIssueDraft(draft)}
          onExit={props.onExit ? exit : undefined}
        >
          {view === 'items' && !detailsOpen ? add : null}
        </TaskBar>
        {props.duplicateNumber ? <DuplicateWarning number={draft.number} /> : null}

        {(props.servedBefore ?? []).length > 0 ? (
          <p className={styles.warning} role="status" data-testid="served-before">
            {(props.servedBefore ?? [])
              .map((s) => `الإذن ${s.permit} اتصرف قبل كده في دفعة ${s.batch}`)
              .join('، ')}
            . راجعه قبل الاعتماد.
          </p>
        ) : null}

        {view === 'review' ? (
          <IssueReview
            draft={draft}
            items={items}
            totals={draftTotals(draft, priceOf)}
            overdrawn={overdrawn}
            movements={props.movements}
            problems={problems}
            errors={errors}
            posting={phase.kind === 'posting'}
            onBack={() => setView('items')}
            onPost={post}
            note={leftOutNote}
          />
        ) : (
          <>
            {detailsOpen ? (
              <>
                <IssueHeader
                  draft={draft}
                  onChange={edit}
                  permitText={permitText}
                  onPermitText={setPermitText}
                  onDone={closeDetails}
                  reps={props.reps}
                />
                <h2 className={styles.step}>الأصناف</h2>
                {add}
              </>
            ) : null}
            {rows.length === 0 ? (
              <p className={styles.note}>
                ابحث عن صنف بالمقاس أو الصفحة أو الاسم، أو اقرا الباركود بالكاميرا. كل صنف بيتضاف
                بقطعة، وزوّد الكمية من الأزرار.
              </p>
            ) : (
              <div className={desk ? styles.table : undefined}>
                {desk ? <IssueTableHead /> : null}
                {requested}
              </div>
            )}
            {leftOutNote}
            {props.kits ? (
              <KitsButton control={props.kits} draft={draft} items={items} onAdd={takeKit} />
            ) : null}
            {props.onDelete && (props.stored || !isBlankIssueDraft(draft)) ? (
              <DeleteDraft title={`تمسح دفعة ${draft.number}؟`} onDelete={props.onDelete} />
            ) : null}
          </>
        )}
      </WorkSplit>

      <SubstituteSheet
        open={substituteFor !== null}
        requested={subTarget}
        shortQty={subShort}
        items={items}
        availableOf={(code) => availableOf(stock, code, draft.issued)}
        onPick={(sub, qty) => {
          if (substituteFor) edit(addSubstitute(draft, substituteFor, sub.code, qty, stock))
          setSubstituteFor(null)
        }}
        onNegative={() => {
          setReasonFor(substituteFor)
          setSubstituteFor(null)
        }}
        onClose={() => setSubstituteFor(null)}
      />
      <ReasonSheet
        open={reasonFor !== null}
        title="سبب الصرف بالسالب"
        summary={
          reasonItem
            ? `${itemLabel(reasonItem)} · الرصيد ${ltr(String(balanceOf(stock, reasonFor ?? '')))} · الصنف هيظهر في تسويات معلّقة`
            : undefined
        }
        presets={NEGATIVE_PRESETS}
        initial={
          draft.issued.find((l) => l.itemCode === reasonFor && l.negativeReason)?.negativeReason ??
          ''
        }
        onSave={saveReason}
        onClose={() => setReasonFor(null)}
      />
    </section>
  )
}

function DuplicateWarning({ number }: { readonly number: number }) {
  return (
    <p className={styles.warning} role="status" data-testid="duplicate-number">
      فيه دفعة تانية بنفس الرقم {number}، اتعملت من جهاز تاني. الرقم مش هيتغيّر عشان ممكن يكون
      اتطبع.
    </p>
  )
}
