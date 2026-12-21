import type { MovementType } from '../../../domain/movementsView'
import { MOVEMENT_TYPES } from '../../../domain/types'
import styles from './TypeMark.module.css'

/** Each type has its own fill and its own drawn glyph, so it never rests on colour alone. */
const MARKS: Readonly<Record<MovementType, { readonly tone: string; readonly path: string }>> = {
  [MOVEMENT_TYPES.ADD]: { tone: 'add', path: 'M4 9h10M9 4v10' }, // plus: in
  [MOVEMENT_TYPES.ISSUE]: { tone: 'issue', path: 'M4 9h10' }, // minus: out
  [MOVEMENT_TYPES.RETURN]: {
    tone: 'return',
    path: 'M7.5 4.5L4.5 7.5l3 3M4.5 7.5H11a3 3 0 010 6H8',
  }, // back
  [MOVEMENT_TYPES.ADJUST]: { tone: 'adjust', path: 'M5 6.5h8M9 2.5v8M5 14h8' }, // plus-minus
}

export interface TypeMarkProps {
  readonly type: MovementType
  /** Show the type's word beside the badge (default). Off where the word is already said. */
  readonly withLabel?: boolean
}

/** The movement type: a 24 px badge with its glyph, and the word. */
export function TypeMark({ type, withLabel = true }: TypeMarkProps) {
  const mark = MARKS[type]
  return (
    <span className={styles.mark} data-type={mark.tone}>
      <span className={styles.badge} aria-hidden="true">
        <svg viewBox="0 0 18 18" focusable="false">
          <path d={mark.path} />
        </svg>
      </span>
      {withLabel ? <span className={styles.label}>{type}</span> : null}
    </span>
  )
}
