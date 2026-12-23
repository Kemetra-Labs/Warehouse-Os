import { parseQtyInput } from '../../../domain/fieldInput'
import { replaceOnType } from '../../components/replaceOnType'
import styles from './Count.module.css'

export interface CountFieldProps {
  readonly name: string
  /** Said in place of the usual label where the same item has a second field. */
  readonly label?: string
  /** Null while the item is uncounted: the field is empty, never a zero. */
  readonly value: number | null
  /** What was typed when it is not a whole number: kept here, marked, and never counted. */
  readonly invalid: string | null
  /** Null when the field is emptied. */
  readonly onCommit: (value: number | null) => void
  readonly onInvalid: (text: string) => void
}

const textOf = (value: number | null): string => (value === null ? '' : String(value))

/** Enter goes to the next item, so a whole shelf is typed without leaving the number keys. */
function focusNext(from: HTMLInputElement): void {
  const fields = [...(from.closest('ul')?.querySelectorAll<HTMLInputElement>('input') ?? [])]
  const next = fields[fields.indexOf(from) + 1]
  if (!next) return from.blur()
  next.focus()
}

/** The count of one item. */
export function CountField({ name, label, value, invalid, onCommit, onInvalid }: CountFieldProps) {
  return (
    <input
      className={styles.qty}
      type="text"
      inputMode="numeric"
      enterKeyHint="next"
      dir="ltr"
      autoComplete="off"
      aria-label={label ?? `العدد الفعلي: ${name}`}
      aria-invalid={invalid !== null}
      placeholder="؟"
      value={invalid ?? textOf(value)}
      onFocus={replaceOnType}
      onChange={(e) => {
        const text = e.target.value
        const qty = text.trim() === '' ? null : parseQtyInput(text)
        if (qty === null && text.trim() !== '') onInvalid(text)
        else onCommit(qty)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
        e.preventDefault()
        focusNext(e.currentTarget)
      }}
    />
  )
}
