import { getHeldCounts } from '../heldCounts'
import type { Outbox, OutboxEntry } from '../outbox'
import {
  isTransientError,
  messageOf,
  payloadOf,
  retryEntry,
  type PostOutbox,
  type PostOutcome,
} from '../post'
import { saveHeldCount } from './counts'
import { checkEntry, deleteDraftDoc, entryDeps } from './entries'
import { saveIssueDraft } from './issues'
import { saveDraft } from './receipts'

export type RetryResult =
  | { readonly ok: false }
  /** `outcome` settles when the server answers; never while offline, never rejects. */
  | { readonly ok: true; readonly outcome: Promise<PostOutcome> }

/** Sends a stored entry again. */
export function retryOutboxEntry(
  entry: OutboxEntry,
  outbox: PostOutbox & Pick<Outbox, 'reopen'>,
): Promise<RetryResult> {
  return retryEntry(entry, { ...entryDeps(outbox), outbox })
}

/** `held`: the server has it, so there is nothing to cancel. `unknown`: it could not be asked. */
export type DropResult = 'dropped' | 'held' | 'unknown'

/**
 * Closes refused entries that are not wanted. With `ask`, the server may have taken them after all:
 * it is asked first, since a document it counts must never be told as cancelled.
 */
export async function dropRefused(
  rows: readonly OutboxEntry[],
  ask: boolean,
  outbox: Pick<Outbox, 'markDropped' | 'markAcked' | 'reopen' | 'markFailed'>,
): Promise<DropResult> {
  let held = false
  for (const row of ask ? rows : []) {
    const payload = payloadOf(row)
    if (!payload) continue
    try {
      if (!(await checkEntry(payload))) continue
      await outbox.markAcked(row.id, row.attempt)
    } catch (err) {
      if (isTransientError(err)) return 'unknown'
      // Held with other content: it is told as such, and closed by reviewing it.
      const attempt = await outbox.reopen(row)
      if (attempt !== null) await outbox.markFailed(row.id, messageOf(err), attempt)
    }
    held = true
  }
  if (held) return 'held'
  await outbox.markDropped(rows.map((r) => r.id))
  return 'dropped'
}

/**
 * Writes a refused document back as its draft, over the one that is there. Queued locally at once,
 * so the screen it opens on finds it even offline. The outbox keeps its copy until it is posted.
 */
export function draftFromRefused(row: OutboxEntry): void {
  const entry = payloadOf(row)?.entry
  // A refusal shows in the sync pill.
  if (entry?.receipt) saveDraft(row.id, entry.receipt).catch(() => undefined)
  else if (entry?.issue) saveIssueDraft(row.id, entry.issue).catch(() => undefined)
  else if (entry?.count) saveHeldCount(row.id, entry.count)
}

/** Deletes the draft of a refused document that is not wanted; the outbox holds the same content. */
export function deleteRefusedDraft(id: string): void {
  getHeldCounts().discard(id)
  deleteDraftDoc(id).catch(() => undefined)
}
