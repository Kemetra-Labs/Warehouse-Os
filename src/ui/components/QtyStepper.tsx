import { useState, type FocusEvent, type KeyboardEvent } from 'react'
import { parseQtyInput } from '../../domain/fieldInput'
import { classify, isReaderText } from '../../domain/search'
import { Glyph } from './Glyph'
import styles from './QtyStepper.module.css'
import { replaceOnType } from './replaceOnType'

export interface QtyStepperProps {
  /** The committed count. When it changes from outside (a scan), the text follows. */
  readonly value: number
  /** What the number is, for the field's name (not shown). */
  readonly label: string
  readonly onCommit: (value: number) => void
  /**
   * Told whether the text now in the field is a whole number. Invalid text commits nothing, so the
   * committed value alone cannot say that the field and the value have drifted apart.
   */
  readonly onValidChange?: (valid: boolean) => void
  /** A handheld reader typed a barcode here, with its Enter: the count is as it was before. */
  readonly onBarcode?: (text: string) => void
  /** At one piece the − becomes a bin with this name, which takes the item off. */
  readonly remove?: { readonly label: string; readonly run: () => void }
  /** Enter on a whole number: done with this count. */
  readonly onEnter?: () => void
}

/** Longer text than this is not a count (see `parseQtyInput`). */
const LONGEST_QTY = 5

type ParseQty = (text: string) => number | null

/** The text of a whole-number input that follows its committed value but keeps what was typed. */
function useQtyText(
  value: number,
  onCommit: (value: number) => void,
  onValidChange?: (valid: boolean) => void,
  parse: ParseQty = parseQtyInput,
  onBarcode?: (text: string) => void,
) {
  const [text, setText] = useState(String(value))
  const [synced, setSynced] = useState(value)
  /** The count before the typing in hand: what a barcode typed over it puts back. */
  const [before, setBefore] = useState(value)
  if (value !== synced) {
    setSynced(value)
    setBefore(value)
    setText(String(value))
  }
  const set = (next: number): void => {
    setSynced(next)
    setBefore(next)
    setText(String(next))
    onValidChange?.(true)
    onCommit(next)
  }
  const type = (next: string): void => {
    setText(next)
    const n = parse(next)
    onValidChange?.(n !== null)
    if (n !== null) {
      setSynced(n)
      onCommit(n)
    } else if (next.length > LONGEST_QTY && synced !== before) {
      // Its first digits were read as a count: that was never one.
      setSynced(before)
      onCommit(before)
    }
  }
  const keyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter' || !onBarcode || !isReaderText(classify(text))) return
    e.preventDefault()
    setText(String(before))
    onValidChange?.(true)
    onBarcode(text)
  }
  const focus = (e: FocusEvent<HTMLInputElement>): void => {
    setBefore(value)
    replaceOnType(e)
  }
  return { text, valid: parse(text) !== null, set, type, focus, keyDown }
}

export interface QtyBoxProps {
  readonly value: number
  /** Shown above the number. */
  readonly label: string
  readonly onCommit: (value: number) => void
  /** As on `QtyStepper`: told whether the text now in the field is a whole number. */
  readonly onValidChange?: (valid: boolean) => void
  /** As on `QtyStepper`. */
  readonly onBarcode?: (text: string) => void
}

/**
 * A labelled whole-number box beside a count (what the invoice says). Zero shows empty with a
 * question mark, so a quantity that is still missing reads as missing.
 */
export function QtyBox({ value, label, onCommit, onValidChange, onBarcode }: QtyBoxProps) {
  const qty = useQtyText(value, onCommit, onValidChange, parseQtyInput, onBarcode)
  return (
    <label className={styles.box}>
      <span className={styles.boxLabel}>{label}</span>
      <input
        className={styles.boxInput}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        placeholder="؟"
        value={value === 0 && qty.text === '0' ? '' : qty.text}
        aria-invalid={!qty.valid}
        onFocus={qty.focus}
        onChange={(e) => qty.type(e.target.value)}
        onKeyDown={qty.keyDown}
      />
    </label>
  )
}

/** An emptied field is one being retyped, not a zero. */
const parseCount: ParseQty = (text) => (text.trim() === '' ? null : parseQtyInput(text))

/** Where a bin takes the item off, only the bin does: typing never removes it. */
const parseAtLeastOne: ParseQty = (text) => parseCount(text) || null

function Bin() {
  return (
    <svg className={styles.bin} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M2.5 4.5h11M6 4.5V2.8h4v1.7M4 4.5l.6 8.7h6.8l.6-8.7M6.7 7v3.8M9.3 7v3.8" />
    </svg>
  )
}

/**
 * A count with −/+ around it, small enough to sit on the item's own line. The numeral is a real
 * input, so typing a number stays possible; text that is not a whole number, or no text yet, is
 * kept as typed and marked invalid, and nothing is committed.
 */
export function QtyStepper(props: QtyStepperProps) {
  const { value, label, onCommit, onValidChange, remove, onEnter } = props
  const { text, valid, set, type, focus, keyDown } = useQtyText(
    value,
    onCommit,
    onValidChange,
    remove ? parseAtLeastOne : parseCount,
    props.onBarcode,
  )

  return (
    <div className={styles.stepper}>
      {remove && value <= 1 ? (
        <button
          type="button"
          className={styles.step}
          aria-label={remove.label}
          onClick={remove.run}
        >
          <Bin />
        </button>
      ) : (
        <button
          type="button"
          className={styles.step}
          aria-label="نقّص واحد"
          disabled={value <= 0}
          onClick={() => set(Math.max(0, value - 1))}
        >
          <Glyph kind="minus" />
        </button>
      )}
      <label className={styles.field}>
        <span className={styles.sr}>{label}</span>
        <input
          className={styles.input}
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          value={text}
          aria-invalid={!valid}
          onFocus={focus}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            keyDown(e)
            if (e.defaultPrevented) return
            if (e.key !== 'Enter' || !valid || !onEnter) return
            e.preventDefault()
            onEnter()
          }}
        />
      </label>
      <button
        type="button"
        className={styles.step}
        aria-label="زوّد واحد"
        onClick={() => set(value + 1)}
      >
        <Glyph kind="plus" />
      </button>
    </div>
  )
}
