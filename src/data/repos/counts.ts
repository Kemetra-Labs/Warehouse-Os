import type { StoredMovement } from '../../domain/cancel'
import { countedLines, scopeLabel, variance, type CountDraft } from '../../domain/count'
import { cairoToday } from '../../domain/dates'
import type { CountRow } from '../../domain/entry'
import { getDeviceId } from '../deviceId'
import { getHeldCounts } from '../heldCounts'
import type { Outbox } from '../outbox'
import {
  postCancelEntry,
  postCountEntry,
  type CancelAttempt,
  type CountPostResult,
} from '../posting'
import { entryDeps, mergeDraftDoc } from './entries'

type PostingOutbox = Pick<Outbox, 'put' | 'markAcked' | 'markFailed'>

export interface CountAuthor {
  readonly uid: string
  readonly deviceId: string
}

/**
 * Writes the lines of `draft` into this device's part of an open count. Every device has its own
 * part and the latest line of an item is picked on reading, so a write that arrives late can
 * neither wipe nor outrank a later count. Rules refuse it once the count is posted. Settles when the
 * server answers; what it accepted is no longer held on this device.
 */
export function saveCountDraft(id: string, draft: CountDraft): Promise<void> {
  const { businessDate, scope, lines } = draft
  return mergeDraftDoc(id, {
    kind: 'count',
    status: 'draft',
    businessDate,
    scope,
    lines: { [getDeviceId()]: Object.fromEntries(lines.map((l) => [l.itemCode, l])) },
  }).then(() => getHeldCounts().release(id, lines))
}

/** Saves lines kept on this device until the server has them (see `heldCounts`). */
export function saveHeldCount(id: string, draft: CountDraft): void {
  const held = getHeldCounts()
  held.hold(id, draft)
  saveCountDraft(id, draft).catch(() => undefined) // refused: they stay held, and are offered
}

/** Posts a count (اعتماد) as one entry; works offline, like every post. */
export function postCount(
  input: CountAuthor & { readonly id: string; readonly draft: CountDraft },
  outbox: PostingOutbox,
): Promise<CountPostResult> {
  return postCountEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Cancels a posted count: a reversal for every difference it wrote. */
export function cancelCount(
  count: CountRow,
  input: CountAuthor & { readonly reason: string; readonly movements: readonly StoredMovement[] },
  outbox: PostingOutbox,
): Promise<CancelAttempt> {
  return postCancelEntry(
    {
      ...input,
      kind: 'count',
      docId: count.id,
      status: count.status,
      today: cairoToday(),
      label: `جرد ${scopeLabel(count.scope)}`,
      expectedMovements: countedLines(count.lines).filter((l) => variance(l) !== 0).length,
    },
    entryDeps(outbox),
  )
}
