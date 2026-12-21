import styles from './ReceiveTopBar.module.css'

/** The four steps of a receipt, in order. */
export const RECEIVE_STEPS = ['البيانات', 'العدّ', 'المراجعة', 'الاعتماد'] as const

/** 0 البيانات, 1 العدّ, 2 المراجعة, 3 الاعتماد (posted or cancelled). */
export type ReceiveStep = 0 | 1 | 2 | 3

export interface ReceiveTopBarProps {
  readonly step: ReceiveStep
  /** The screen's heading. */
  readonly title: string
  /** Leaves the task for the home screen. */
  readonly onExit: () => void
  /** The draft has something in it, so leaving keeps it as a draft (autosaved). */
  readonly savedAsDraft: boolean
}

const TICK = 'M3.5 8.5l3 3 6-7'
const CROSS = 'M5 5l10 10M15 5L5 15'
const CHEVRON = 'M10 3L5 8l5 5'

/**
 * The task bar of receiving: a clear ✕ that leaves (the draft is already saved), the step's title,
 * and where this step sits in البيانات ← العدّ ← المراجعة ← الاعتماد.
 */
export function ReceiveTopBar({ step, title, onExit, savedAsDraft }: ReceiveTopBarProps) {
  return (
    <header className={styles.bar}>
      <button
        type="button"
        className={styles.exit}
        aria-label={savedAsDraft ? 'خروج للرئيسية، الإذن اتحفظ كمسودة' : 'خروج للرئيسية'}
        onClick={onExit}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d={CROSS} />
        </svg>
      </button>
      <div className={styles.titles}>
        <h1 id="receive-title" className={styles.title}>
          {title}
        </h1>
        <ol className={styles.steps} aria-label="خطوات الاستلام">
          {RECEIVE_STEPS.map((name, i) => {
            const state = i < step ? 'done' : i === step ? 'current' : 'next'
            return (
              <li
                key={name}
                className={styles[state]}
                aria-current={state === 'current' ? 'step' : undefined}
              >
                {i > 0 ? (
                  <svg className={styles.sep} viewBox="0 0 16 16" aria-hidden="true">
                    <path d={CHEVRON} />
                  </svg>
                ) : null}
                {state === 'done' ? (
                  <svg className={styles.tick} viewBox="0 0 16 16" aria-hidden="true">
                    <path d={TICK} />
                  </svg>
                ) : null}
                {name}
              </li>
            )
          })}
        </ol>
      </div>
      {savedAsDraft ? (
        <p className={styles.saved} data-testid="saved-as-draft">
          اتحفظت كمسودة
        </p>
      ) : null}
    </header>
  )
}
