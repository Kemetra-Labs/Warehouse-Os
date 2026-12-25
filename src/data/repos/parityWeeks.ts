import { collection, doc, setDoc } from '../firestore'
import { parityWeekSchema, type ParityWeek } from '../../domain/parityWeeks'
import { getFirebase } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchWrite } from '../sync'
import { listenCollection } from './shared'

/** The weekly comparisons with the workbook, all of them. One that cannot be read is left out. */
export function subscribeParityWeeks(listener: Listener<ParityWeek>): Unsubscribe {
  const { db } = getFirebase()
  return listenCollection(
    collection(db, 'parityWeeks'),
    parityWeekSchema,
    {
      onData: (rows, meta) =>
        listener.onData(
          rows.map((r) => r.value),
          meta,
        ),
      onError: listener.onError,
    },
    () => undefined,
  )
}

/** The week's last comparison takes the place of the one before it. */
export function saveParityWeek(week: ParityWeek): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(setDoc(doc(db, 'parityWeeks', week.id), week))
}
