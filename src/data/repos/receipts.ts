import type { StoredMovement } from '../../domain/cancel'
import { cairoToday } from '../../domain/dates'
import { toDraftDoc, type ReceiptDraft } from '../../domain/receipt'
import type { Receipt } from '../../domain/types'
import type { Outbox } from '../outbox'
import {
  postCancelEntry,
  postReceiptEntry,
  type CancelAttempt,
  type PostResult,
  type ReceiptPostInput,
} from '../posting'
import { entryDeps, readDocument, saveDraftDoc } from './entries'

export type ReceiptDoc = Receipt & { readonly id: string }

type PostingOutbox = Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>

/** Writes (or overwrites) a draft. Rules refuse it once the receipt is posted. */
export function saveDraft(id: string, draft: ReceiptDraft): Promise<void> {
  return saveDraftDoc(id, { ...toDraftDoc(draft), status: 'draft', kind: 'receipt' })
}

/**
 * Posts a receipt (اعتماد) as one entry. Returns as soon as the outbox holds it: it never waits
 * for the server, so it works offline. `committed` settles when the server answers.
 */
export function postReceipt(
  input: Omit<ReceiptPostInput, 'today'>,
  outbox: PostingOutbox,
): Promise<PostResult> {
  return postReceiptEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Reads one receipt from the local cache (or the server when online). */
export async function getReceipt(id: string): Promise<ReceiptDoc | null> {
  return (await readDocument(id)).receipts[0] ?? null
}

export interface CancelReceiptDocInput {
  readonly reason: string
  /** Every movement the app knows. */
  readonly movements: readonly StoredMovement[]
  readonly uid: string
  readonly deviceId: string
}

/** Cancels a posted receipt (إلغاء): one cancel entry with a reversal per line movement. */
export function cancelReceiptDoc(
  receipt: ReceiptDoc,
  input: CancelReceiptDocInput,
  outbox: PostingOutbox,
): Promise<CancelAttempt> {
  const no = receipt.deliveryNo.trim()
  return postCancelEntry(
    {
      ...input,
      kind: 'receipt',
      docId: receipt.id,
      status: receipt.status,
      today: cairoToday(),
      label: no === '' ? 'الاستلام' : `إذن ${no}`,
      // A line that counted nothing wrote no movement.
      expectedMovements: receipt.lines.filter((l) => l.countedQty > 0).length,
    },
    entryDeps(outbox),
  )
}
