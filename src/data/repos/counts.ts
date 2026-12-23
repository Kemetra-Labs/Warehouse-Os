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
import { entryDeps, mergeDraftDoc, updateCountLines } from './entries'

type PostingOutbox = Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>

export interface CountAuthor {
  readonly uid: string
  readonly deviceId: string
}

/** An open count with the lines to write, and whether its draft is there already. */
export type CountSave = CountDraft & { readonly isOpen: boolean }

/**
 * Writes the lines of `draft` into this device's part of a count. Every device has its own part
 * and the latest line of an item is picked on reading, so a write that arrives late can neither
 * wipe nor outrank a later count. Rules refuse it once the count is posted.
 */
export function saveCountDraft(id: string, draft: CountSave): Promise<void> {
  const { businessDate, scope, lines } = draft
  if (draft.isOpen) return updateCountLines(id, getDeviceId(), lines)
  return mergeDraftDoc(id, {
    kind: 'count',
    status: 'draft',
    businessDate,
    scope,
    lines: { [getDeviceId()]: Object.fromEntries(lines.map((l) => [l.itemCode, l])) },
  })
}

/** Starts a count from lines counted before, and keeps it on this device too until it is posted (see `heldCounts`). */
export function saveHeldCount(id: string, draft: CountDraft): void {
  getHeldCounts().hold(id, draft)
  saveCountDraft(id, { ...draft, isOpen: false }).catch(() => undefined) // refused: they stay held, and are offered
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
