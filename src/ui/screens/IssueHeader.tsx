import { useId, type FormEvent } from 'react'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import type { IssueDraft } from '../../domain/issue'
import { addPermit, parsePermit, removePermit } from '../../domain/issueEdit'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { Glyph } from '../components/Glyph'
import { TaskBarChip } from '../components/TaskBar'
import styles from './IssueHeader.module.css'

export interface IssueHeaderProps {
  readonly draft: IssueDraft
  readonly onChange: (draft: IssueDraft) => void
  /** The permit number being typed. The screen holds it, so راجع and ✕ add it like تمام does. */
  readonly permitText: string
  readonly onPermitText: (text: string) => void
  /** Adds a typed permit and closes the form; a text that is not a number keeps it open. */
  readonly onDone: () => void
  /** Representatives already written on batches, offered while typing. */
  readonly reps?: readonly string[]
}

const NOT_DIGITS = 'رقم الإذن لازم يكون أرقام بس'

/** The permit numbers as chips, each with its own ✕. */
function PermitChips({
  permits,
  onRemove,
}: {
  readonly permits: readonly string[]
  readonly onRemove: (permit: string) => void
}) {
  if (permits.length === 0) return null
  return (
    <ul className={styles.chips} aria-label="أرقام الأذون">
      {permits.map((p) => (
        <li key={p} className={styles.chip}>
          <Bdi>{p}</Bdi>
          <button
            type="button"
            className={styles.remove}
            aria-label={`مسح الإذن ${p}`}
            onClick={() => onRemove(p)}
          >
            <Glyph kind="cross" />
          </button>
        </li>
      ))}
    </ul>
  )
}

function Fields({
  draft,
  onChange,
  permitText,
  onPermitText,
  onDone,
  reps = [],
}: IssueHeaderProps) {
  const repsId = useId()
  const permit = parsePermit(permitText)
  const bad = permitText.trim() !== '' && permit === null

  const addTyped = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    if (permit === null) return
    onChange(addPermit(draft, permit))
    onPermitText('')
  }

  return (
    <div className={styles.fields}>
      <label className={styles.field}>
        <span>اسم المندوب</span>
        <input
          className={styles.input}
          type="text"
          dir="auto"
          autoComplete="off"
          list={repsId}
          value={draft.rep}
          onChange={(e) => onChange({ ...draft, rep: e.target.value })}
        />
      </label>
      <datalist id={repsId}>
        {reps.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <form className={styles.adder} onSubmit={addTyped}>
        <label className={styles.field}>
          <span>رقم إذن المريض (أرقام بس)</span>
          <input
            className={styles.input}
            type="text"
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            enterKeyHint="done"
            aria-invalid={bad}
            value={permitText}
            onChange={(e) => onPermitText(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={permit === null}>
          إضافة إذن
        </Button>
      </form>
      {bad ? (
        <p className={styles.warn} role="alert">
          {NOT_DIGITS}
        </p>
      ) : null}
      <PermitChips permits={draft.permits} onRemove={(p) => onChange(removePermit(draft, p))} />
      <label className={styles.field}>
        <span>تاريخ الصرف</span>
        <input
          className={styles.input}
          type="date"
          max={cairoToday()}
          value={draft.businessDate}
          onChange={(e) =>
            onChange({ ...draft, businessDate: e.target.value || draft.businessDate })
          }
        />
      </label>
      <Button onClick={onDone}>تمام، للأصناف</Button>
    </div>
  )
}

/** Step 1, المندوب والأذون: the representative, the permit numbers (digits only) and the date. */
export function IssueHeader(props: IssueHeaderProps) {
  const titleId = useId()
  return (
    <section className={styles.box} aria-labelledby={titleId} data-testid="batch-details">
      <h2 id={titleId} className={styles.title}>
        المندوب والأذون
      </h2>
      <Fields {...props} />
    </section>
  )
}

/** What fits in the bar beside the name and the date; the rest are counted. */
const SHOWN_PERMITS = 4

/** The same details once closed: one line in the task bar, and tapping it opens the form. */
export function IssueHeaderChip({
  draft,
  onEdit,
}: {
  readonly draft: IssueDraft
  readonly onEdit: () => void
}) {
  const rep = draft.rep.trim()
  return (
    <div data-testid="batch-details">
      <TaskBarChip onClick={onEdit}>
        <span className={styles.sr}>تعديل: </span>
        {rep === '' ? <span className={styles.missing}>من غير مندوب</span> : <b>{rep}</b>} ·{' '}
        {draft.permits.length} إذن
        {draft.permits.length > 0 ? (
          <>
            {' '}
            (<Bdi>{draft.permits.slice(0, SHOWN_PERMITS).join(', ')}</Bdi>
            {draft.permits.length > SHOWN_PERMITS
              ? ` و${draft.permits.length - SHOWN_PERMITS} كمان`
              : ''}
            )
          </>
        ) : null}{' '}
        · {formatDay(draft.businessDate)}
      </TaskBarChip>
    </div>
  )
}
