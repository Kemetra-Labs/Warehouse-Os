import type { FocusEvent } from 'react'

/**
 * `onFocus` of a field whose number is replaced, not added to: what is typed next takes the place
 * of what is there. The tap that brings the focus puts the caret down after it, so the text is
 * selected again when that tap ends. A later tap places the caret as usual, and a part selected by
 * dragging stays selected.
 */
export function replaceOnType(e: Pick<FocusEvent<HTMLInputElement>, 'currentTarget'>): void {
  const field = e.currentTarget
  field.select()
  const done = new AbortController()
  const { signal } = done
  const stop = (): void => done.abort()
  field.addEventListener(
    'click',
    () => {
      if (field.selectionStart === field.selectionEnd) field.select()
      stop()
    },
    { signal },
  )
  // Typing or leaving comes first: the next tap is not the one that brought the focus.
  field.addEventListener('input', stop, { signal })
  field.addEventListener('blur', stop, { signal })
}
