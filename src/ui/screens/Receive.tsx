import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { countOf } from '../../domain/arabicCount'
import { isBlankDraft, patchLine, removeLine, restoreLine } from '../../domain/receiptEdit'
import { itemLabel } from '../../domain/itemLabel'
import type { ExistingReceipt, ReceiptDraft } from '../../domain/receipt'
import type { Item, ReceiptLine } from '../../domain/types'
import { Scanner } from '../../scan/Scanner'
import type { ScanSource } from '../../scan/types'
import { Button } from '../components/Button'
import { FieldValidityProvider } from '../components/FieldValidity'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { SearchBox } from '../components/SearchBox'
import { TaskBar } from '../components/TaskBar'
import { UndoBar } from '../components/UndoBar'
import { LineCard } from './LineCard'
import styles from './Receive.module.css'
import { headerStarted, ReceiveHeader, ReceiveHeaderStep } from './ReceiveHeader'
import { RECEIVE_STEPS, receiveTitle } from './receive/steps'
import { useLineKeys } from './receive/useLineKeys'
import { useReceiveFlow } from './useReceiveFlow'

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
  const exit = props.onExit ?? (() => undefined)
  const savedAsDraft = !isBlankDraft(draft)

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
    const card = openLine.current
    const missing = MISSING.map((q) => card?.querySelector<HTMLElement>(q)).find((el) => el)
    missing?.focus()
  }
  // Newest on top: the receipt's lines in reverse, under the open line.
  const newestFirst = [...draft.lines].reverse()

  return (
    <FieldValidityProvider value={reportValidity}>
      <section
        className={styles.screen}
        aria-labelledby="receive-title"
        data-camera={cameraOff ? 'off' : 'on'}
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
            onResolve={flow.onSearch}
            suggestFrom={items}
            onPickItem={flow.pickChosen}
          />
          {cameraOff ? (
            <p className={styles.note}>الكاميرا مش شغالة. اكتب الرقم أو اسم الصنف في الخانة.</p>
          ) : (
            <div className={styles.camera} data-large={largeCamera ? 'true' : undefined}>
              <Scanner
                fill
                source={scanSource}
                onCode={flow.onCode}
                onUnavailable={() => setCameraOff(true)}
                onEnlarge={largeCamera ? undefined : () => setLargeCamera(true)}
              />
              {largeCamera ? (
                <button
                  type="button"
                  className={styles.shrink}
                  onClick={() => setLargeCamera(false)}
                >
                  صغّر
                </button>
              ) : null}
            </div>
          )}
        </TaskBar>

        <div ref={list} className={styles.list}>
          {flow.notice ? (
            <p className={styles.notice} role="status" data-testid="notice">
              {flow.notice}
            </p>
          ) : null}
          {pending ? (
            <div ref={openLine} className={styles.openLine}>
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
                onDiscard={() => {
                  offerUndo(pending, null)
                  flow.discardPending()
                }}
              />
            </div>
          ) : null}
          {badFields ? (
            <p className={styles.notice} role="alert" data-testid="bad-fields">
              فيه خانة مكتوب فيها رقم مش صحيح (باللون الأحمر). صلّحها الأول وبعدين راجع.
            </p>
          ) : null}

          {newestFirst.map((line) => (
            <LineCard
              key={lineKeys.keyOf(line.n)}
              mode="saved"
              line={line}
              item={itemOf(line)}
              businessDate={draft.businessDate}
              onChange={(patch) => onChange(patchLine(draft, line.n, patch))}
              onPickItem={() => flow.askResolve({ kind: 'line', n: line.n })}
              onRemove={() => {
                offerUndo(line, lineKeys.remove(line.n))
                onChange(removeLine(draft, line.n))
              }}
              onAddBatch={() => {
                const item = itemOf(line)
                if (item) flow.startBatch(item)
              }}
            />
          ))}

          {pending === null && draft.lines.length === 0 ? (
            <p className={styles.empty}>
              {cameraOff
                ? 'دوّر على أول صنف في الخانة اللي فوق.'
                : 'وجّه الكاميرا على باركود أول علبة، أو دوّر على الصنف.'}
            </p>
          ) : null}
        </div>

        <footer className={styles.footer}>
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
        </footer>

        <ItemPickerSheet
          open={flow.chooseItems !== null}
          title="اختار الصنف"
          note="الرقم ده يطابق أكتر من صنف. اختار الصنف الصح."
          items={items}
          candidates={flow.chooseItems ?? []}
          onPick={flow.pickChosen}
          onClose={flow.closeChoose}
        />
        <ItemPickerSheet
          open={flow.resolving !== null}
          title="الباركود مش معروف"
          note="اختار الصنف اللي الباركود ده بتاعه. هيتربط بعد الاعتماد، والمرة الجاية يتعرف لوحده."
          items={items}
          onPick={flow.pickResolved}
          onClose={flow.closeResolve}
        />
      </section>
    </FieldValidityProvider>
  )
}
