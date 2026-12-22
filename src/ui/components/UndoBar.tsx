import { useEffect, useRef } from 'react'
import styles from './UndoBar.module.css'

/** Long enough to read the line and reach the button. */
export const UNDO_MS = 6_000

export interface UndoBarProps {
  /** What was removed. */
  readonly text: string
  readonly onUndo: () => void
  /** The time ran out. */
  readonly onClose: () => void
}

/**
 * After something is removed: what it was, and "تراجع" for a few seconds. It sits in the footer,
 * so it covers nothing. Give it a key per removal, so each one gets its own time.
 */
export function UndoBar({ text, onUndo, onClose }: UndoBarProps) {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const timer = setTimeout(() => close.current(), UNDO_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className={styles.bar} role="status" data-testid="undo">
      <span className={styles.text}>{text}</span>
      <button type="button" className={styles.undo} onClick={onUndo}>
        تراجع
      </button>
    </div>
  )
}
