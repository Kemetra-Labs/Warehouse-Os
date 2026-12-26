import type { KeptFormState } from '../useKeptForm'
import styles from './KeptNotice.module.css'

/** Above a form that came back with what was typed before: says so, and clears it when asked. */
export function KeptNotice({
  of,
}: {
  readonly of: Pick<KeptFormState<unknown>, 'notice' | 'wipe' | 'undoWipe'>
}) {
  if (of.notice === null) return null
  const kept = of.notice === 'kept'
  return (
    <div className={styles.bar} role="status" data-testid="kept-form">
      <span>{kept ? 'رجّعنا اللي كنت كاتبه وما سجّلتوش.' : 'اتمسح اللي كان مكتوب.'}</span>
      <button type="button" onClick={kept ? of.wipe : of.undoWipe}>
        {kept ? 'امسحه وابدأ من الأول' : 'تراجع'}
      </button>
    </div>
  )
}
