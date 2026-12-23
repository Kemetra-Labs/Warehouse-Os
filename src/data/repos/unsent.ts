import type { Outbox, OutboxEntry } from '../outbox'
import { retryEntry, type PostOutcome } from '../post'
import { entryDeps } from './entries'

export type RetryResult =
  | { readonly ok: false }
  /** `outcome` settles when the server answers; never while offline, never rejects. */
  | { readonly ok: true; readonly outcome: Promise<PostOutcome> }

/** Sends a stored entry again. */
export function retryOutboxEntry(
  entry: OutboxEntry,
  outbox: Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>,
): Promise<RetryResult> {
  return retryEntry(entry, entryDeps(outbox))
}
