import { collection, doc, setDoc } from '../firestore'
import { parityWeekSchema, type ParityWeek } from '../../domain/parityWeeks'
import { getFirebase, waitForWrites } from '../firebase'
import type { Listener, Unsubscribe } from '../listener'
import { watchWrite } from '../sync'
import { serverIds } from './importStore'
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

/**
 * Whether the server holds exactly these entries. They never change, so the same ids are the same
 * ledger. What waits on the device is answered first; with no network this fails or waits.
 */
export async function isServerLedger(entryIds: readonly string[]): Promise<boolean> {
  await waitForWrites()
  const there = await serverIds('entries')
  return there.size === entryIds.length && entryIds.every((id) => there.has(id))
}

/** The week's last comparison takes the place of the one before it. */
export function saveParityWeek(week: ParityWeek): Promise<void> {
  const { db } = getFirebase()
  return watchWrite(setDoc(doc(db, 'parityWeeks', week.id), week))
}
