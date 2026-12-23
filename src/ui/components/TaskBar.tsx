import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { useDesk } from '../screens/movements/useWide'
import { Glyph } from './Glyph'
import styles from './TaskBar.module.css'
import { TaskStateContext } from './TaskState'

export interface TaskBarProps {
  /** The heading's id: the screen's section is labelled by it. */
  readonly titleId: string
  readonly title: string
  /** Given, the heading takes focus: a task that moves it there when the step changes. */
  readonly titleRef?: Ref<HTMLHeadingElement>
  /** Under the title: whose document this is, or a `TaskBarChip` that edits it. */
  readonly sub?: ReactNode
  readonly steps: readonly string[]
  /** What the steps are of, for a screen reader: "خطوات الصرف". */
  readonly stepsLabel: string
  /** The current step; null on a document opened after it was posted, which has no steps. */
  readonly step: number | null
  /** The draft has something in it, so leaving keeps it. */
  readonly saved: boolean
  readonly onExit?: () => void
  /** Docked under the bar and scrolling with it: the search box, the camera. */
  readonly children?: ReactNode
}

function Tick() {
  return (
    <svg className={styles.tick} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  )
}

const isTyping = (el: Element | null): boolean =>
  el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio'

/**
 * True from typing in the work below until the next scroll. Not only until the field is left: a
 * tap on a button leaves the field first, and a bar that came back then would take the tap.
 */
function useReleased(bar: RefObject<HTMLElement | null>): boolean {
  const [released, setReleased] = useState(false)
  useEffect(() => {
    const inBar = (): boolean => bar.current?.contains(document.activeElement) === true
    const typingBelow = (): boolean =>
      isTyping(document.activeElement) &&
      !inBar() &&
      bar.current?.parentElement?.contains(document.activeElement) === true
    const onFocus = (): void => {
      if (typingBelow()) setReleased(true)
      else if (inBar()) setReleased(false)
    }
    const onScroll = (): void => {
      if (!typingBelow()) setReleased(false)
    }
    document.addEventListener('focusin', onFocus)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      document.removeEventListener('focusin', onFocus)
      window.removeEventListener('scroll', onScroll)
    }
  }, [bar])
  return released
}

/**
 * The top of every full-screen task (receiving, issuing, counting): ✕ at the start, what is being
 * worked on, its one state at the end ("اتحفظت", or the sync pill when there is something to say),
 * and the steps. It stays at the top while the work scrolls under it.
 */
export function TaskBar(props: TaskBarProps) {
  const { titleId, title, titleRef, sub, steps, stepsLabel, step, saved, onExit, children } = props
  const desk = useDesk()
  const bar = useRef<HTMLElement>(null)
  const task = useContext(TaskStateContext)
  const showPill = task !== null && !(saved && task.calm)
  // A laptop has no keyboard to come up over the field, so there the bar never lets go.
  const released = useReleased(bar) && !desk
  return (
    <header ref={bar} className={styles.bar} data-task-bar data-released={released || undefined}>
      <div className={styles.row}>
        {onExit ? (
          <button
            type="button"
            className={styles.exit}
            aria-label={saved ? 'خروج، واللي كتبته اتحفظ كمسودة' : 'خروج'}
            onClick={onExit}
          >
            <Glyph kind="cross" />
          </button>
        ) : null}
        <div className={styles.what}>
          <h1
            id={titleId}
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            className={styles.title}
          >
            {title}
          </h1>
          {sub ? <div className={styles.sub}>{sub}</div> : null}
        </div>
        {showPill ? (
          task.pill
        ) : saved ? (
          <p className={styles.saved} role="status" data-testid="saved-as-draft">
            اتحفظت
          </p>
        ) : null}
      </div>
      {step === null ? null : (
        <ol className={styles.steps} aria-label={stepsLabel}>
          {steps.map((label, i) => {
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
      {children}
    </header>
  )
}

export interface TaskBarChipProps {
  readonly onClick: () => void
  readonly children: ReactNode
}

/** The document's details as one line under the title; tapping it edits them. */
export function TaskBarChip({ onClick, children }: TaskBarChipProps) {
  return (
    <button type="button" className={styles.chip} onClick={onClick}>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="M2.5 13.5l.7-3L10.8 3a1.5 1.5 0 012.1 2.1L5.5 12.8l-3 .7zM9.5 4.3l2.2 2.2" />
      </svg>
      <span className={styles.chipText}>{children}</span>
    </button>
  )
}
