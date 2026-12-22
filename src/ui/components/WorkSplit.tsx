import type { ReactNode } from 'react'
import { useDesk } from '../screens/movements/useWide'
import styles from './WorkSplit.module.css'

export interface SummaryRow {
  readonly label: string
  readonly value: ReactNode
  /** Something to settle: red for what is short, amber for what needs a look. */
  readonly tone?: 'short' | 'attn'
}

export interface WorkSplitProps {
  /** The task bar and the work under it. */
  readonly children: ReactNode
  /** The one next step, with what may stand over it; null on a step that has its own. */
  readonly action: ReactNode
  /** On a laptop only: over the summary (the camera). */
  readonly top?: ReactNode
  /** On a laptop only: what the work amounts to so far. */
  readonly summary: { readonly title: string; readonly rows: readonly SummaryRow[] }
}

/**
 * The body of a task. On a phone: the work, and the next step fixed in the thumb zone. On a laptop:
 * the work, and beside it a panel that stays in view with the summary and the same next step.
 */
export function WorkSplit({ children, action, top, summary }: WorkSplitProps) {
  const desk = useDesk()
  return (
    <div className={styles.split} data-split={action === null ? undefined : 'true'}>
      <div className={styles.main}>{children}</div>
      {action === null ? null : (
        <footer className={styles.side}>
          {desk ? (
            <>
              {top}
              <section className={styles.panel} aria-label={summary.title} data-testid="summary">
                <h2 className={styles.title}>{summary.title}</h2>
                <dl className={styles.rows}>
                  {summary.rows.map((row) => (
                    <div key={row.label} data-tone={row.tone}>
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </>
          ) : null}
          {action}
        </footer>
      )}
    </div>
  )
}
