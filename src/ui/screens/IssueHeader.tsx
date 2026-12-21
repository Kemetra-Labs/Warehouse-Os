import { useId, useState, type FormEvent } from 'react'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import type { IssueDraft } from '../../domain/issue'
import { addPermit, parsePermit, removePermit } from '../../domain/issueEdit'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { Glyph } from '../components/Glyph'
import styles from './IssueHeader.module.css'

export interface IssueHeaderProps {
  readonly draft: IssueDraft
  readonly onChange: (draft: IssueDraft) => void
  /** Open: the fields. Closed: one summary line with an edit button. */
  readonly expanded: boolean
  readonly onExpandedChange: (expanded: boolean) => void
}

const NOT_DIGITS = 'رقم الإذن لازم يكون أرقام بس'

/** The permit numbers as chips, each with its own ✕ when they can still be removed. */
function PermitChips({
  permits,
  onRemove,
}: {
  readonly permits: readonly string[]
  readonly onRemove?: (permit: string) => void
}) {
  if (permits.length === 0) return null
  return (
    <ul className={styles.chips} aria-label="أرقام الأذون">
      {permits.map((p) => (
        <li key={p} className={onRemove ? styles.chip : `${styles.chip} ${styles.still}`}>
          <Bdi>{p}</Bdi>
          {onRemove ? (
            <button
              type="button"
              className={styles.remove}
              aria-label={`مسح الإذن ${p}`}
              onClick={() => onRemove(p)}
            >
              <Glyph kind="cross" />
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

interface FieldsProps extends IssueHeaderProps {
  readonly permitText: string
  readonly onPermitText: (text: string) => void
  readonly onDone: () => void
}

function Fields({ draft, onChange, permitText, onPermitText, onDone }: FieldsProps) {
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
          value={draft.rep}
          onChange={(e) => onChange({ ...draft, rep: e.target.value })}
        />
      </label>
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

/**
 * Step 1, المندوب والأذون: the representative, the permit numbers (digits only, as chips) and the
 * date. Open, it is a short form; closed, one summary line with the chips and an edit button.
 */
export function IssueHeader(props: IssueHeaderProps) {
  const { draft, expanded, onExpandedChange } = props
  const titleId = useId()
  const bodyId = useId()
  // The permit being typed lives here, so تمام can add it before the form closes.
  const [permitText, setPermitText] = useState('')
  const repMissing = draft.rep.trim() === ''

  // A permit number typed but not added is added now; one that is not a number keeps the form
  // open (the red line under the box says why) rather than being dropped.
  const done = (): void => {
    if (permitText.trim() !== '') {
      const permit = parsePermit(permitText)
      if (permit === null) return
      props.onChange(addPermit(draft, permit))
      setPermitText('')
    }
    onExpandedChange(false)
  }

  return (
    <section className={styles.box} aria-labelledby={titleId} data-testid="batch-details">
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          المندوب والأذون
        </h2>
        {expanded ? null : (
          <Button
            aria-expanded={false}
            aria-controls={bodyId}
            onClick={() => onExpandedChange(true)}
          >
            تعديل
          </Button>
        )}
      </div>
      <div id={bodyId}>
        {expanded ? (
          <Fields {...props} permitText={permitText} onPermitText={setPermitText} onDone={done} />
        ) : (
          <div className={styles.summary}>
            <p className={styles.line}>
              {repMissing ? (
                <span className={styles.missing}>من غير مندوب</span>
              ) : (
                <b>{draft.rep}</b>
              )}
              <span className={styles.meta}>
                {' '}
                · {draft.permits.length} إذن · {formatDay(draft.businessDate)}
              </span>
            </p>
            <PermitChips permits={draft.permits} />
          </div>
        )}
      </div>
    </section>
  )
}
