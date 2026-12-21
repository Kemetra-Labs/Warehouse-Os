import { Glyph } from '../components/Glyph'
import styles from './IssueTopBar.module.css'

export const ISSUE_STEPS = ['المندوب والأذون', 'الأصناف', 'المراجعة', 'الاعتماد'] as const

/** Index into `ISSUE_STEPS`. */
export type IssueStep = 0 | 1 | 2 | 3

export interface IssueTopBarProps {
  readonly number: number
  /** Where the batch is; null for a batch opened after it was posted (no steps then). */
  readonly step: IssueStep | null
  /** The draft has something in it, so leaving keeps it as a draft. */
  readonly savedAsDraft: boolean
  readonly onExit?: () => void
}

function Tick() {
  return (
    <svg className={styles.tick} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  )
}

/**
 * The top of the issuing task: a clear ✕ out (the draft stays), the batch number, and the four
 * steps with the current one marked by weight, a filled bar and `aria-current`, not colour alone.
 */
export function IssueTopBar({ number, step, savedAsDraft, onExit }: IssueTopBarProps) {
  return (
    <header className={styles.bar}>
      <div className={styles.row}>
        <div className={styles.what}>
          <span className={styles.kicker}>صرف للمندوب</span>
          <h1 id="issue-title" className={styles.title}>
            دفعة {number}
          </h1>
        </div>
        {savedAsDraft ? (
          <p className={styles.saved} role="status">
            اتحفظت كمسودة
          </p>
        ) : null}
        {onExit ? (
          <button
            type="button"
            className={styles.exit}
            onClick={onExit}
            aria-label={savedAsDraft ? 'خروج، والدفعة اتحفظت كمسودة' : 'خروج'}
          >
            <Glyph kind="cross" />
            <span>خروج</span>
          </button>
        ) : null}
      </div>
      {step === null ? null : (
        <ol className={styles.steps} aria-label="خطوات الصرف">
          {ISSUE_STEPS.map((label, i) => {
            const state = i < step ? 'done' : i === step ? 'current' : 'next'
            return (
              <li
                key={label}
                className={styles[state]}
                aria-current={i === step ? 'step' : undefined}
              >
                {state === 'done' ? <Tick /> : null}
                <span>{label}</span>
                {state === 'done' ? <span className={styles.sr}> (خلصت)</span> : null}
              </li>
            )
          })}
        </ol>
      )}
    </header>
  )
}
