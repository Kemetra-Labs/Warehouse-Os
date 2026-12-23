import type { StoredMovement } from '../../domain/cancel'
import { cairoToday } from '../../domain/dates'
import { newIssueDraft, nextBatchNumber, toDraftDoc, type IssueDraft } from '../../domain/issue'
import type { IssueBatch } from '../../domain/types'
import type { Outbox } from '../outbox'
import {
  postCancelEntry,
  postIssueEntry,
  type CancelAttempt,
  type IssuePostInput,
  type IssuePostResult,
} from '../posting'
import { entryDeps, readDocument, saveDraftDoc } from './entries'

export type IssueBatchDoc = IssueBatch & { readonly id: string }

type PostingOutbox = Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>

/** A new, empty draft numbered after every batch the app knows (R10), dated today in Cairo. */
export function startIssueDraft(known: readonly { readonly number: number }[]): IssueDraft {
  return newIssueDraft(nextBatchNumber(known), cairoToday())
}

/** Writes (or overwrites) a draft. Rules refuse it once the batch is posted. */
export function saveIssueDraft(id: string, draft: IssueDraft): Promise<void> {
  return saveDraftDoc(id, { ...toDraftDoc(draft), status: 'draft', kind: 'issue' })
}

/**
 * Posts a batch (اعتماد) as one entry. Returns as soon as the outbox holds it: it never waits
 * for the server, so it works offline. `committed` settles when the server answers.
 */
export function postIssueBatch(
  input: Omit<IssuePostInput, 'today'>,
  outbox: PostingOutbox,
): Promise<IssuePostResult> {
  return postIssueEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Reads one batch from the local cache (or the server when online). */
export async function getIssueBatch(id: string): Promise<IssueBatchDoc | null> {
  return (await readDocument(id)).issueBatches[0] ?? null
}

export interface CancelIssueDocInput {
  readonly reason: string
  /** Every movement the app knows. */
  readonly movements: readonly StoredMovement[]
  readonly uid: string
  readonly deviceId: string
}

/** Cancels a posted batch (إلغاء): one cancel entry with a reversal per movement. */
export function cancelIssueDoc(
  batch: IssueBatchDoc,
  input: CancelIssueDocInput,
  outbox: PostingOutbox,
): Promise<CancelAttempt> {
  return postCancelEntry(
    {
      ...input,
      kind: 'issue',
      docId: batch.id,
      status: batch.status,
      today: cairoToday(),
      label: `دفعة ${batch.number}`,
      expectedMovements: batch.issued.length,
    },
    entryDeps(outbox),
  )
}
