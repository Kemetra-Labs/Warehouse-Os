import type { ManualInput } from '../../domain/adjust'
import { cairoToday } from '../../domain/dates'
import type { Outbox } from '../outbox'
import {
  postBatchReturn,
  postManualEntry,
  postSupplierReturnCancelEntry,
  postSupplierReturnEntry,
  type BatchReturn,
  type ManualAttempt,
  type ReturnAttempt,
} from '../posting'
import { entryDeps } from './entries'

export interface PostManualInput {
  /** A UUID made once per press of "save". */
  readonly id: string
  readonly form: ManualInput
  readonly uid: string
  readonly deviceId: string
}

/**
 * Posts a return or an adjustment as one entry. Returns as soon as the outbox holds it, so it
 * works offline; `committed` settles when the server answers.
 */
export function postManualMovement(
  input: PostManualInput,
  outbox: Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>,
): Promise<ManualAttempt> {
  return postManualEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Posts what came back of an issue batch; works offline, like every post. */
export function returnFromBatch(
  input: Omit<BatchReturn, 'today'>,
  outbox: Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>,
): Promise<ManualAttempt> {
  return postBatchReturn({ ...input, today: cairoToday() }, entryDeps(outbox))
}

type SupplierReturnPost = Omit<Parameters<typeof postSupplierReturnEntry>[0], 'today'>
type SupplierReturnUndo = Omit<Parameters<typeof postSupplierReturnCancelEntry>[0], 'today'>

/** A permit of goods going back to a company; works offline. */
export function postSupplierReturn(
  input: SupplierReturnPost,
  outbox: Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>,
): Promise<ReturnAttempt> {
  return postSupplierReturnEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Puts back on the stock what a permit took off. */
export function cancelSupplierReturn(
  input: SupplierReturnUndo,
  outbox: Pick<Outbox, 'put' | 'putAll' | 'markAcked' | 'markFailed'>,
): Promise<ReturnAttempt> {
  return postSupplierReturnCancelEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}
