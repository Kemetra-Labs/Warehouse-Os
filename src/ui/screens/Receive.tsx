import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { countOf } from '../../domain/arabicCount'
import {
  isBlankDraft,
  lineDiff,
  patchLine,
  removeLine,
  restoreLine,
} from '../../domain/receiptEdit'
import { itemLabel } from '../../domain/itemLabel'
import { formatMoney } from '../../domain/money'
import { receiptTotalMinor, type ExistingReceipt, type ReceiptDraft } from '../../domain/receipt'
import { classify, isBarcode } from '../../domain/search'
import type { Item, ReceiptLine } from '../../domain/types'
import { Scanner } from '../../scan/Scanner'
import type { ScanCode, ScanFeedback, ScanSource } from '../../scan/types'
import { Button } from '../components/Button'
import { DeleteDraft } from '../components/DeleteDraft'
import { FieldValidityProvider } from '../components/FieldValidity'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { SearchBox } from '../components/SearchBox'
import { TaskBar } from '../components/TaskBar'
import { UndoBar } from '../components/UndoBar'
import { WorkSplit, type SummaryRow } from '../components/WorkSplit'
import { LineCard, LineTableHead } from './LineCard'
import { useDesk } from './movements/useWide'
import styles from './Receive.module.css'
import { headerStarted, ReceiveHeader, ReceiveHeaderStep } from './ReceiveHeader'
import { RECEIVE_STEPS, receiveTitle } from './receive/steps'
import { useLineKeys } from './receive/useLineKeys'
import { useReceiveFlow, type SearchFeedback } from './useReceiveFlow'

export interface ReceiveProps {
  readonly draft: ReceiptDraft
  readonly items: readonly Item[]
  /** Every receipt the app knows, to spot a repeated delivery note (FR-030b). */
  readonly existing: readonly ExistingReceipt[]
  /** The id of this receipt, so it never counts as its own duplicate. */
  readonly selfId: string
  /** Companies already written on receipts, offered while typing. */
  readonly suppliers?: readonly string[]
  /** The camera and detector; tests pass a fake. */
  readonly scanSource?: ScanSource
  readonly onChange: (draft: ReceiptDraft) => void
  readonly initialOpen?: ReceiptLine | null
  /** Saves the receipt together with the line still being filled in. */
  readonly onKeep?: (draft: ReceiptDraft) => void
  readonly onOpenExisting: (id: string) => void
  readonly onReview: () => void
  /** The ✕: leave the task (the draft is autosaved). */
  readonly onExit?: () => void
  /** Deletes the draft for good and leaves. Without it: no such button. */
  readonly onDelete?: () => void
  /** The store holds this draft, even if it was emptied since. */
  readonly stored?: boolean
}

interface Removed {
  readonly line: ReceiptLine
  /** The open line at that moment: the offer ends when another is opened, or the same goods could
      be counted twice. */
  readonly pendingKey: number
  /** The row's own key, given back to it; null for the open line. */
  readonly rowKey: number | null
  readonly key: number
}

const itemNameOf = (item: Item | null): string => (item ? itemLabel(item) : 'السطر')

/** Lines and pieces in hand, the open line included: exactly what the review will show. */
function reviewLabel(draft: ReceiptDraft, pending: ReceiptLine | null): string {
  const lines = pending ? [...draft.lines, pending] : draft.lines
  if (lines.length === 0) return 'راجع'
  const pieces = lines.reduce((sum, l) => sum + l.countedQty, 0)
  return `راجع · ${countOf(lines.length, 'line')}، ${countOf(pieces, 'piece')}`
}

/** What the receipt amounts to so far, for the panel beside the laptop's table. */
function summaryRows(draft: ReceiptDraft, pending: ReceiptLine | null): SummaryRow[] {
  const lines = pending ? [...draft.lines, pending] : draft.lines
  const differing = lines.filter((l) => l.invoicedQty > 0 && lineDiff(l) !== 0).length
  return [
    { label: 'سطور', value: lines.length },
    { label: 'قطع اتعدّت', value: lines.reduce((sum, l) => sum + l.countedQty, 0) },
    ...(differing > 0
      ? [{ label: 'فيها فرق عن الفاتورة', value: differing, tone: 'attn' as const }]
      : []),
    { label: 'القيمة (ج)', value: formatMoney(receiptTotalMinor(lines)) },
  ]
}

const FINISH_TYPING = 'خلّص كتابة الأول (المس برّه الخانة) وبعدين اقرا الصنف.'

/** What to fill in first on an open line that cannot join yet, in the order the card asks for it. */
const MISSING = [
  '[data-field="item"] button',
  '[aria-invalid="true"]',
  '[data-field="invoiced"] input:placeholder-shown',
  '[data-field="expiry"] input',
] as const

/**
 * Receiving as a focused task. Step 1 (البيانات) types the paper note's header once. Step 2
 * (العدّ) docks the search box at the top with the camera as a strip under it (a tap enlarges it),
 * and lists the lines below, newest first; each line joins the receipt by itself when the next
 * item comes or review is pressed. One primary button in the thumb zone: "ابدأ العدّ", then
 * "راجع", which says what the open line still needs while it needs something.
 */
export function Receive(props: ReceiveProps) {
  const { draft, items, scanSource, onChange } = props
  const [cameraOff, setCameraOff] = useState(false)
  const [largeCamera, setLargeCamera] = useState(false)
  // A draft that already has a header or lines opens straight on counting.
  const [counting, setCounting] = useState(
    () => headerStarted(draft) || (props.initialOpen ?? null) !== null,
  )
  const flow = useReceiveFlow(props)
  // Fields holding text that is not a number: review waits until they are fixed.
  const invalidFields = useRef(new Set<string>())
  const [badFields, setBadFields] = useState(false)
  const reportValidity = useCallback((id: string, invalid: boolean): void => {
    if (invalid) invalidFields.current.add(id)
    else invalidFields.current.delete(id)
    if (invalidFields.current.size === 0) setBadFields(false)
  }, [])
  /** The line removed last, with "تراجع" beside it for a few seconds. */
  const [removed, setRemoved] = useState<Removed | null>(null)
  const lineKeys = useLineKeys(draft.lines.length)
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const itemOf = (line: ReceiptLine): Item | null =>
    line.itemCode === null ? null : (byCode.get(line.itemCode) ?? null)
  const { pending } = flow
  const offerUndo = (line: ReceiptLine, rowKey: number | null): void =>
    setRemoved((last) => ({
      line,
      rowKey,
      pendingKey: flow.pendingKey,
      key: (last?.key ?? 0) + 1,
    }))
  const undo = ({ line, rowKey }: Removed): void => {
    setRemoved(null)
    if (rowKey === null) return flow.reopen(line)
    lineKeys.restore(line.n, rowKey)
    onChange(restoreLine(draft, line))
  }
  const offered = removed?.pendingKey === flow.pendingKey ? removed : null
  // A new open line comes into view under the docked bar: its count is what the hand needs next,
  // wherever the list was scrolled to.
  const openLine = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    openLine.current?.scrollIntoView?.({ block: 'nearest' })
  }, [flow.pendingKey])
  const desk = useDesk()
  const search = useRef<HTMLInputElement>(null)
  /** What a search by hand did, given anew each time: on a laptop the count is typed next. */
  const [asked, setAsked] = useState<{ readonly got: SearchFeedback } | null>(null)
  const focusMissing = useCallback((): void => {
    const card = openLine.current
    const missing = MISSING.map((q) => card?.querySelector<HTMLElement>(q)).find((el) => el)
    missing?.focus()
  }, [])
  useEffect(() => {
    if (desk && counting && !(document.activeElement instanceof HTMLInputElement))
      search.current?.focus({ preventScroll: true })
  }, [desk, counting])
  useEffect(() => {
    if (asked === null) return
    if (asked.got === 'blocked') return focusMissing()
    if (asked.got !== 'known') return
    const counted = openLine.current?.querySelector('input')
    counted?.focus()
    counted?.select()
  }, [asked, focusMissing])
  const ask = (got: SearchFeedback): void => {
    if (desk) setAsked({ got })
  }
  const toSearch = (): void => {
    if (desk) search.current?.focus({ preventScroll: true })
  }
  /** A barcode read into a count: looked up once the count is back to what it was. */
  const [read, setRead] = useState<{ readonly text: string } | null>(null)
  const lookUp = useRef((_text: string): void => undefined)
  useEffect(() => {
    lookUp.current = (text) => {
      search.current?.focus({ preventScroll: true })
      const got = flow.onSearch(classify(text))
      if (got === 'blocked') ask(got)
    }
  })
  useEffect(() => {
    if (read !== null) lookUp.current(read.text)
  }, [read])
  /**
   * On a laptop Enter goes through the open line's fields, and from the last one back to the search.
   * On a phone it puts the keyboard away, and the camera counts again.
   */
  const onLineKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const from = e.target
    if (e.defaultPrevented || e.key !== 'Enter' || !(from instanceof HTMLInputElement)) return
    // This Enter only ends a word the keyboard is still putting together.
    if (e.nativeEvent.isComposing) return
    e.preventDefault()
    if (!desk) return from.blur()
    if (from.getAttribute('aria-invalid') === 'true') return
    const fields = [...e.currentTarget.querySelectorAll('input')]
    const next = fields[fields.indexOf(from) + 1] ?? search.current
    next?.focus()
    next?.select()
  }
  const onCode = (code: ScanCode): ScanFeedback => {
    const at = document.activeElement
    // A read now would change the number, or join the line, under the keys. The search holds nothing
    // of the receipt, and on a laptop the focus rests in it.
    const typing = at instanceof HTMLInputElement && at !== search.current
    return flow.onCode(code, typing ? FINISH_TYPING : null)
  }
  const exit = props.onExit ?? (() => undefined)
  const savedAsDraft = !isBlankDraft(draft)
  const deleteDraft =
    props.onDelete && (props.stored || savedAsDraft || pending !== null) ? (
      <DeleteDraft title="تمسح مسودة الاستلام؟" onDelete={props.onDelete} />
    ) : null

  if (!counting) {
    return (
      <section data-column="work" className={styles.screen} aria-labelledby="receive-title">
        <TaskBar
          titleId="receive-title"
          title={receiveTitle(draft)}
          steps={RECEIVE_STEPS}
          stepsLabel="خطوات الاستلام"
          step={0}
          saved={savedAsDraft}
          onExit={exit}
        />
        <ReceiveHeaderStep
          draft={draft}
          existing={props.existing}
          selfId={props.selfId}
          suppliers={props.suppliers}
          onChange={onChange}
          onOpenExisting={props.onOpenExisting}
          onStart={() => setCounting(true)}
        />
        {deleteDraft}
      </section>
    )
  }

  const goReview = (): void => {
    const bad = invalidFields.current.size > 0
    setBadFields(bad)
    if (!bad) flow.review()
    // Refused: take the hand to what stopped it.
    if (bad) {
      list.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    if (flow.problem === null) return
    focusMissing()
  }
  // Newest on top: the receipt's lines in reverse, under the open line.
  const newestFirst = [...draft.lines].reverse()
  const camera = cameraOff ? (
    <p className={styles.note}>الكاميرا مش شغالة. اكتب الرقم أو اسم الصنف في الخانة.</p>
  ) : (
    <div className={styles.camera} data-large={largeCamera ? 'true' : undefined}>
      <Scanner
        fill
        source={scanSource}
        onCode={onCode}
        onUnavailable={() => setCameraOff(true)}
        onEnlarge={largeCamera ? undefined : () => setLargeCamera(true)}
      />
      {largeCamera ? (
        <button type="button" className={styles.shrink} onClick={() => setLargeCamera(false)}>
          صغّر
        </button>
      ) : null}
    </div>
  )
  const next = (
    <>
      {offered ? (
        <UndoBar
          key={offered.key}
          text={`اتمسح: ${itemNameOf(itemOf(offered.line))}`}
          onUndo={() => undo(offered)}
          onClose={() => setRemoved(null)}
        />
      ) : null}
      <Button
        variant="primary"
        size="main"
        disabled={draft.lines.length === 0 && pending === null}
        data-testid="to-review"
        onClick={goReview}
      >
        {flow.problem === null ? reviewLabel(draft, pending) : `كمّل السطر: ${flow.problem}`}
      </Button>
    </>
  )

  return (
    <FieldValidityProvider value={reportValidity}>
      <section
        data-column="desk"
        className={styles.screen}
        aria-labelledby="receive-title"
        data-camera={cameraOff ? 'off' : 'on'}
      >
        <WorkSplit
          action={next}
          top={camera}
          summary={{ title: 'ملخص الاستلام', rows: summaryRows(draft, pending) }}
        >
          <TaskBar
            titleId="receive-title"
            title={receiveTitle(draft)}
            sub={
              <ReceiveHeader
                draft={draft}
                existing={props.existing}
                selfId={props.selfId}
                suppliers={props.suppliers}
                onChange={onChange}
                onOpenExisting={props.onOpenExisting}
              />
            }
            steps={RECEIVE_STEPS}
            stepsLabel="خطوات الاستلام"
            step={1}
            saved={savedAsDraft}
            onExit={exit}
          >
            <SearchBox
              clearOnSubmit
              inputRef={search}
              onTextChange={flow.onSearchText}
              onResolve={(cls) => {
                const got = flow.onSearch(cls)
                // A handheld reader types a barcode and Enter: the next one must not land in a count.
                if (!isBarcode(cls)) ask(got)
              }}
              suggestFrom={items}
              onPickItem={(item) => ask(flow.pickChosen(item))}
            />
            {desk ? null : camera}
          </TaskBar>

          <div ref={list} className={styles.list}>
            {flow.notice ? (
              <p className={styles.notice} role="status" data-testid="notice">
                {flow.notice}
              </p>
            ) : null}
            {pending ? (
              <div ref={openLine} className={styles.openLine} onKeyDown={onLineKey}>
                <LineCard
                  key={flow.pendingKey}
                  mode="pending"
                  line={pending}
                  item={itemOf(pending)}
                  businessDate={draft.businessDate}
                  onChange={flow.patchPending}
                  onCountedValidChange={flow.setCountedValid}
                  onInvoicedValidChange={flow.setInvoicedValid}
                  onPickItem={() => flow.askResolve({ kind: 'pending' })}
                  onBarcode={(text) => setRead({ text })}
                  onDiscard={() => {
                    offerUndo(pending, null)
                    flow.discardPending()
                    toSearch()
                  }}
                />
              </div>
            ) : null}
            {badFields ? (
              <p className={styles.notice} role="alert" data-testid="bad-fields">
                فيه خانة مكتوب فيها رقم مش صحيح (باللون الأحمر). صلّحها الأول وبعدين راجع.
              </p>
            ) : null}

            {newestFirst.length > 0 ? (
              <div className={desk ? styles.table : styles.list}>
                {desk ? <LineTableHead /> : null}
                {newestFirst.map((line) => (
                  <LineCard
                    key={lineKeys.keyOf(line.n)}
                    mode="saved"
                    desk={desk}
                    line={line}
                    item={itemOf(line)}
                    businessDate={draft.businessDate}
                    onChange={(patch) => onChange(patchLine(draft, line.n, patch))}
                    onPickItem={() => flow.askResolve({ kind: 'line', n: line.n })}
                    onRemove={() => {
                      offerUndo(line, lineKeys.remove(line.n))
                      onChange(removeLine(draft, line.n))
                      toSearch()
                    }}
                    onAddBatch={() => {
                      const item = itemOf(line)
                      if (item) flow.startBatch(item)
                    }}
                  />
                ))}
              </div>
            ) : null}

            {pending === null && draft.lines.length === 0 ? (
              <p className={styles.empty}>
                {cameraOff
                  ? 'دوّر على أول صنف في الخانة اللي فوق.'
                  : 'وجّه الكاميرا على باركود أول علبة، أو دوّر على الصنف.'}
              </p>
            ) : null}
            {deleteDraft}
          </div>
        </WorkSplit>

        <ItemPickerSheet
          open={flow.chooseItems !== null}
          title="اختار الصنف"
          note="الرقم ده يطابق أكتر من صنف. اختار الصنف الصح."
          items={items}
          candidates={flow.chooseItems ?? []}
          onPick={(item) => ask(flow.pickChosen(item))}
          onClose={flow.closeChoose}
        />
        <ItemPickerSheet
          open={flow.resolving !== null}
          title="الباركود مش معروف"
          note="اختار الصنف اللي الباركود ده بتاعه. هيتربط بعد الاعتماد، والمرة الجاية يتعرف لوحده."
          items={items}
          onPick={(item) => {
            const open = flow.resolving?.kind === 'pending'
            flow.pickResolved(item)
            if (open) ask('known')
          }}
          onClose={flow.closeResolve}
        />
      </section>
    </FieldValidityProvider>
  )
}
