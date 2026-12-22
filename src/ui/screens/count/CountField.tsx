import { useState } from 'react'
import { parseQtyInput } from '../../../domain/fieldInput'
import styles from './Count.module.css'

export interface CountFieldProps {
  readonly name: string
  /** Null while the item is uncounted: the field is empty, never a zero. */
  readonly value: number | null
  /** Null when the field is emptied. Text that is not a whole number is never sent. */
  readonly onCommit: (value: number | null) => void
  readonly onValid: (valid: boolean) => void
}

const textOf = (value: number | null): string => (value === null ? '' : String(value))

/** Enter goes to the next item, so a whole shelf is typed without leaving the number keys. */
function focusNext(from: HTMLInputElement): void {
  const fields = [...(from.closest('ul')?.querySelectorAll<HTMLInputElement>('input') ?? [])]
  const next = fields[fields.indexOf(from) + 1]
  if (!next) return from.blur()
  next.focus()
  next.select()
}

/** The count of one item. */
export function CountField({ name, value, onCommit, onValid }: CountFieldProps) {
  const [text, setText] = useState(() => textOf(value))
  const [synced, setSynced] = useState(value)
  if (value !== synced) {
    // A scan, or the other device, changed it.
    setSynced(value)
    setText(textOf(value))
  }
  const read = (t: string): number | null => (t.trim() === '' ? null : parseQtyInput(t))
  const valid = text.trim() === '' || read(text) !== null

  return (
    <input
      className={styles.qty}
      type="text"
      inputMode="numeric"
      enterKeyHint="next"
      dir="ltr"
      autoComplete="off"
      aria-label={`العدد الفعلي: ${name}`}
      aria-invalid={!valid}
      placeholder="؟"
      value={text}
      onChange={(e) => {
        const next = e.target.value
        const n = read(next)
        const ok = next.trim() === '' || n !== null
        setText(next)
        onValid(ok)
        if (!ok || n === value) return
        setSynced(n)
        onCommit(n)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
        e.preventDefault()
        focusNext(e.currentTarget)
      }}
    />
  )
}
