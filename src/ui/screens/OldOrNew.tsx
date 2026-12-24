import { useId, type ReactNode } from 'react'
import styles from './OldOrNew.module.css'

export interface OldOrNewProps {
  readonly legend: ReactNode
  readonly here: ReactNode
  readonly file: ReactNode
  /** Whether the file's value is the chosen one. The program's is until someone chooses. */
  readonly taken: boolean
  readonly disabled?: boolean
  readonly onPick: (taken: boolean) => void
}

/** One value the program holds beside the one a file has: a person picks which stays. */
export function OldOrNew({ legend, here, file, taken, disabled, onPick }: OldOrNewProps) {
  const name = useId()
  return (
    <fieldset className={styles.choice} disabled={disabled}>
      <legend>{legend}</legend>
      <label className={styles.option}>
        <input type="radio" name={name} checked={!taken} onChange={() => onPick(false)} />
        <span>
          <small>في البرنامج</small> {here}
        </span>
      </label>
      <label className={styles.option}>
        <input type="radio" name={name} checked={taken} onChange={() => onPick(true)} />
        <span>
          <small>في الملف</small> {file}
        </span>
      </label>
    </fieldset>
  )
}
