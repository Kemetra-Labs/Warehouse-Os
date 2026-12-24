import { getHeldCounts } from '../heldCounts'
import type { OutboxEntry } from '../outbox'
import { payloadOf, retryEntry, type PostOutbox, type PostOutcome } from '../post'
import { saveHeldCount } from './counts'
import { deleteDraftDoc, entryDeps } from './entries'
import { saveIssueDraft } from './issues'
import { saveDraft } from './receipts'

export type RetryResult =
  | { readonly ok: false }
  /** `outcome` settles when the server answers; never while offline, never rejects. */
  | { readonly ok: true; readonly outcome: Promise<PostOutcome> }

/** Sends a stored entry again. */
export function retryOutboxEntry(entry: OutboxEntry, outbox: PostOutbox): Promise<RetryResult> {
  return retryEntry(entry, entryDeps(outbox))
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
