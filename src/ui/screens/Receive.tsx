import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { patchLine, removeLine, isBlankDraft } from '../../domain/receiptEdit'
import type { ExistingReceipt, ReceiptDraft } from '../../domain/receipt'
import type { Item, ReceiptLine } from '../../domain/types'
import { Scanner } from '../../scan/Scanner'
import type { ScanSource } from '../../scan/types'
import { Button } from '../components/Button'
import { FieldValidityProvider } from '../components/FieldValidity'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { SearchBox } from '../components/SearchBox'
import { LineCard } from './LineCard'
import styles from './Receive.module.css'
import { headerStarted, ReceiveHeader, ReceiveHeaderStep } from './ReceiveHeader'
import { ReceiveTopBar } from './receive/ReceiveTopBar'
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

/** Lines and pieces in hand: the receipt's lines plus the open one. */
function tally(draft: ReceiptDraft, pending: ReceiptLine | null) {
  const lines = pending ? [...draft.lines, pending] : draft.lines
  return { lines: lines.length, pieces: lines.reduce((sum, l) => sum + l.countedQty, 0) }
}

/**
 * Receiving as a focused task. Step 1 (البيانات) types the paper note's header once. Step 2
 * (العدّ) docks the camera at the top, keeps the header as a chip, and lists the lines below it,
 * newest first; each line joins the receipt by itself when the next item comes or review is
 * pressed. One primary button in the thumb zone: "ابدأ العدّ", then "راجع واعتمد".
 */
export function Receive(props: ReceiveProps) {
  const { draft, items, scanSource, onChange } = props
  const [cameraOff, setCameraOff] = useState(false)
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
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const itemOf = (line: ReceiptLine): Item | null =>
    line.itemCode === null ? null : (byCode.get(line.itemCode) ?? null)
  const { pending } = flow
  // A new open line comes to the top of the list, under the (now smaller) camera: its count is
  // what the hand needs next, wherever the list was scrolled to.
  const openLine = useRef<HTMLDivElement>(null)
  useEffect(() => {
    openLine.current?.scrollIntoView?.({ block: 'start' })
  }, [flow.pendingKey])
  const exit = props.onExit ?? (() => undefined)
  const savedAsDraft = !isBlankDraft(draft)

  if (!counting) {
    return (
      <section data-column="work" className={styles.screen} aria-labelledby="receive-title">
        <ReceiveTopBar step={0} title="بيانات الإذن" onExit={exit} savedAsDraft={savedAsDraft} />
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

  const count = tally(draft, pending)
  // Newest on top: the receipt's lines in reverse, under the open line.
  const newestFirst = [...draft.lines].reverse()

  return (
    <FieldValidityProvider value={reportValidity}>
      <section
        className={`${styles.screen} ${styles.counting}`}
        aria-labelledby="receive-title"
        data-camera={cameraOff ? 'off' : 'on'}
        data-open={pending ? 'true' : undefined}
      >
        <div className={styles.dock}>
          <ReceiveTopBar step={1} title="العدّ" onExit={exit} savedAsDraft={savedAsDraft} />
          <ReceiveHeader
            draft={draft}
            existing={props.existing}
            selfId={props.selfId}
            suppliers={props.suppliers}
            onChange={onChange}
            onOpenExisting={props.onOpenExisting}
          />
          {cameraOff ? null : (
            <div className={styles.camera}>
              <Scanner
                fill
                source={scanSource}
                onCode={flow.onCode}
                onUnavailable={() => setCameraOff(true)}
              />
            </div>
          )}
        </div>

        <div className={styles.list}>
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
                problem={flow.problem}
                onChange={flow.patchPending}
                onCountedValidChange={flow.setCountedValid}
                onInvoicedValidChange={flow.setInvoicedValid}
                onPickItem={() => flow.askResolve({ kind: 'pending' })}
                onDiscard={flow.discardPending}
              />
            </div>
          ) : null}
          <div className={styles.tally} data-testid="tally">
            <div>
              <b>{count.lines}</b>
              <span>سطور</span>
            </div>
            <div>
              <b>{count.pieces}</b>
              <span>قطعة</span>
            </div>
          </div>
          {cameraOff ? (
            <p className={styles.note}>الكاميرا مش شغالة. اكتب الرقم أو اسم الصنف في الخانة.</p>
          ) : null}
          <SearchBox
            clearOnSubmit
            onResolve={flow.onSearch}
            suggestFrom={items}
            onPickItem={flow.pickChosen}
          />
          {badFields ? (
            <p className={styles.notice} role="alert" data-testid="bad-fields">
              فيه خانة مكتوب فيها رقم مش صحيح (باللون الأحمر). صلّحها الأول وبعدين راجع.
            </p>
          ) : null}

          {newestFirst.map((line) => (
            <LineCard
              key={line.n}
              mode="saved"
              line={line}
              item={itemOf(line)}
              businessDate={draft.businessDate}
              onChange={(patch) => onChange(patchLine(draft, line.n, patch))}
              onPickItem={() => flow.askResolve({ kind: 'line', n: line.n })}
              onRemove={() => onChange(removeLine(draft, line.n))}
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
          <Button
            variant="primary"
            size="main"
            disabled={draft.lines.length === 0 && pending === null}
            onClick={() => {
              const bad = invalidFields.current.size > 0
              setBadFields(bad)
              if (!bad) flow.review()
            }}
          >
            راجع واعتمد · {flow.lineCount} سطور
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
