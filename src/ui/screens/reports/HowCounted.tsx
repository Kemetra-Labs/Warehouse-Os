import { useId, useState, type ReactNode } from 'react'
import styles from './Reports.module.css'

/**
 * How a report's figures are counted: folded on the screen until asked for. `onPaper` keeps it on
 * the printed sheet, folded or not, for what a reader of the paper has to know.
 */
export function HowCounted({
  children,
  onPaper = false,
}: {
  readonly children: ReactNode
  readonly onPaper?: boolean
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className={styles.how}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">؟</span>
        الأرقام دي محسوبة إزاي؟
      </button>
      <p
        id={id}
        className={`${styles.explain} ${onPaper ? styles.keep : ''}`}
        data-folded={open ? undefined : 'true'}
      >
        {children}
      </p>
    </div>
  )
}
