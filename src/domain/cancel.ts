import { buildReversal, type ReversibleMovement } from './ledger'
import type { PlannedMovement } from './receipt'
import { returnsOfBatch } from './returns'
import type { Movement, MovementSource, Receipt } from './types'

/** The documents that can be cancelled. Their movements carry `source.kind` of the same name. */
export type CancelKind = 'receipt' | 'issue' | 'count'

/** A movement as stored: enough to find the ones a document wrote and to reverse them. */
export type StoredMovement = ReversibleMovement & {
  readonly source: MovementSource
  readonly reverses: Movement['reverses']
}

export type CancelProblemCode =
  'not-posted' | 'no-reason' | 'incomplete' | 'already-reversed' | 'too-large'

export interface CancelProblem {
  readonly code: CancelProblemCode
  /** Arabic text for the user. */
  readonly message: string
}

export interface CancelPlan {
  /** One `rev-{id}` تسوية per movement the document wrote. */
  readonly reversals: readonly PlannedMovement[]
  readonly reason: string
}

export type CancelOutcome =
  | { readonly ok: true; readonly plan: CancelPlan }
  | { readonly ok: false; readonly problem: CancelProblem }

export interface CancelInput {
  readonly kind: CancelKind
  readonly docId: string
  readonly status: Receipt['status']
  readonly reason: string
  /** Today in Cairo, `YYYY-MM-DD`: the business date of the reversals. */
  readonly today: string
  readonly uid: string
  readonly deviceId: string
  /** Every movement the app knows. The ones this document wrote are picked out here. */
  readonly movements: readonly StoredMovement[]
  /**
   * How many movements the document wrote when it was posted. A smaller number found means the
   * movements have not all loaded, and cancelling then would leave stock unreversed for good.
   */
  readonly expectedMovements: number
}

/** A cancel is one entry; an entry holds at most this many movements (the rules agree). */
export const MAX_ENTRY_MOVEMENTS = 500

const problem = (code: CancelProblemCode, message: string): CancelOutcome => ({
  ok: false,
  problem: { code, message },
})

const STATUS_MESSAGES: Readonly<Record<Receipt['status'], string>> = {
  draft: 'المستند ده لسه ما اتعتمدش، فمينفعش يتلغي. امسحه من المسودات.',
  posted: '',
  cancelled: 'المستند ده اتلغى قبل كده.',
}

/** The id of the entry that cancels document `docId`: at most one per document, ever. */
export const cancelEntryId = (docId: string): string => `cancel-${docId}`

/** The movements the document wrote itself: its lines, never a reversal of them. */
export function movementsOfDocument(
  movements: readonly StoredMovement[],
  kind: CancelKind,
  docId: string,
): StoredMovement[] {
  return movements.filter(
    (m) => m.source.kind === kind && m.source.id === docId && m.reverses === null,
  )
}

function checkInput(input: CancelInput, own: readonly StoredMovement[]): CancelOutcome | null {
  if (input.status !== 'posted') return problem('not-posted', STATUS_MESSAGES[input.status])
  if (input.reason.trim() === '') return problem('no-reason', 'اكتب سبب الإلغاء.')
  if (own.length !== input.expectedMovements) {
    return problem('incomplete', 'حركات المستند لسه بتتحمّل. استنى لحظة وجرّب تاني.')
  }
  const reversed = new Set(
    input.movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])),
  )
  if (own.some((m) => reversed.has(m.id))) {
    return problem('already-reversed', 'فيه حركات من المستند ده اتعكست قبل كده.')
  }
  return null
}

/**
 * Cancels a posted document: a reversal for every movement it wrote (and, of an issue batch, for
 * what came back of it). Nothing else changes: the price in use is derived from the ledger, so a
 * cancelled receipt stops counting by itself, and GTIN links the receipt taught stay (the barcode-to-item fact is still true).
 */
export function planCancel(input: CancelInput): CancelOutcome {
  const own = movementsOfDocument(input.movements, input.kind, input.docId)
  const refused = checkInput(input, own)
  if (refused) return refused
  const ctx = {
    reason: input.reason,
    businessDate: input.today,
    deviceId: input.deviceId,
    createdBy: input.uid,
    source: { kind: input.kind, id: input.docId },
  }
  // What came back of a batch goes with it: undoing the whole issue would put it back twice.
  const returned = input.kind === 'issue' ? returnsOfBatch(input.movements, input.docId) : []
  const all = [...own, ...returned]
  if (all.length > MAX_ENTRY_MOVEMENTS) {
    return problem('too-large', 'المستند كبير أوي ومينفعش يتلغي مرة واحدة.')
  }
  return {
    ok: true,
    plan: {
      reversals: all.map((m) => buildReversal(m, ctx)),
      reason: input.reason.trim(),
    },
  }
}
