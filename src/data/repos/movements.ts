import type { ManualInput } from '../../domain/adjust'
import { cairoToday } from '../../domain/dates'
import type { Outbox } from '../outbox'
import { postBatchReturn, postManualEntry, type BatchReturn, type ManualAttempt } from '../posting'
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
  outbox: Pick<Outbox, 'put' | 'markAcked' | 'markFailed'>,
): Promise<ManualAttempt> {
  return postManualEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Posts what came back of an issue batch; works offline, like every post. */
export function returnFromBatch(
  input: Omit<BatchReturn, 'today'>,
  outbox: Pick<Outbox, 'put' | 'markAcked' | 'markFailed'>,
): Promise<ManualAttempt> {
  return postBatchReturn({ ...input, today: cairoToday() }, entryDeps(outbox))
}
