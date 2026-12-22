/**
 * Returns against a posted issue batch: what the representative brings back unused. Each goes in as
 * a manual مرتجع at the price it was issued at, under an id that names the line it came from.
 */
import type { ManualProblem } from './adjust'
import type { StoredMovement } from './cancel'
import { MOVEMENT_TYPES, type Movement, type NewMovement } from './types'

export type BatchMovement = Movement & StoredMovement

/** The start of the ids of what came back of one issued movement. */
const prefixOf = (movementId: string): string => `ret-${movementId}-`

const isReturnOf = (m: StoredMovement, batchId: string): boolean =>
  m.type === MOVEMENT_TYPES.RETURN && m.source.kind === 'manual' && m.source.id === batchId

/** What came back of a batch and has not been reversed with it. */
export function returnsOfBatch<M extends StoredMovement>(
  movements: readonly M[],
  batchId: string,
): M[] {
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  return movements.filter((m) => isReturnOf(m, batchId) && !reversed.has(m.id))
}

/** The item is compared too: another device may have posted other lines under the same batch. */
const belongsTo = (back: StoredMovement, issued: StoredMovement): boolean =>
  back.id.startsWith(prefixOf(issued.id)) && back.itemCode === issued.itemCode

export interface ReturnableLine {
  /** The issued movement. */
  readonly movement: BatchMovement
  readonly issued: number
  readonly returned: number
  /** What can still come back. */
  readonly left: number
}

/** Every issued line of a posted batch with what came back of it already. */
export function returnableLines(
  movements: readonly BatchMovement[],
  batchId: string,
): ReturnableLine[] {
  const back = returnsOfBatch(movements, batchId)
  return movements
    .filter((m) => m.source.kind === 'issue' && m.source.id === batchId && m.reverses === null)
    .map((movement) => {
      const returned = back.filter((r) => belongsTo(r, movement)).reduce((n, r) => n + r.qty, 0)
      return {
        movement,
        issued: movement.qty,
        returned,
        left: Math.max(0, movement.qty - returned),
      }
    })
}

export interface ExtraReturn {
  readonly itemCode: string
  readonly qty: number
}

/**
 * Pieces that came back of a batch beyond what it issued: two devices recorded returns with no
 * network, or the batch itself lost to another version of it. The stock is too high by these.
 */
export function extraReturns(
  movements: readonly BatchMovement[],
  batchId: string,
): readonly ExtraReturn[] {
  const lines = returnableLines(movements, batchId)
  const beyond = lines.map((l) => ({
    itemCode: l.movement.itemCode,
    qty: l.returned - l.issued,
  }))
  const strays = returnsOfBatch(movements, batchId)
    .filter((r) => !lines.some((l) => belongsTo(r, l.movement)))
    .map((r) => ({ itemCode: r.itemCode, qty: r.qty }))
  return [...beyond, ...strays].filter((e) => e.qty > 0)
}

export const RETURN_REASON = 'رجع من المندوب'

export interface ReturnContext {
  readonly batchId: string
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  readonly uid: string
  readonly deviceId: string
}

export type ReturnPlan =
  | { readonly ok: false; readonly problems: readonly ManualProblem[] }
  | {
      readonly ok: true
      readonly returns: readonly { readonly id: string; readonly movement: NewMovement }[]
    }

const refuse = (message: string): ReturnPlan => ({
  ok: false,
  problems: [{ code: 'qty', message }],
})

/**
 * One مرتجع for each line that something came back of. The id says how many had come back before
 * and how many come back now: a second tap, a retry, or the same return typed on two devices is
 * written once, and two different returns never share an id, so neither can replace the other in a
 * cancel or a stock count that already took it in.
 */
export function planReturn(
  lines: readonly ReturnableLine[],
  quantities: ReadonlyMap<string, number>,
  ctx: ReturnContext,
): ReturnPlan {
  const back = lines.flatMap((line) => {
    const qty = quantities.get(line.movement.id) ?? 0
    return qty === 0 ? [] : [{ line, qty }]
  })
  if (back.length === 0) return refuse('اكتب رجع كام من صنف واحد على الأقل.')
  if (back.some(({ line, qty }) => !Number.isInteger(qty) || qty < 0 || qty > line.left)) {
    return refuse('المرتجع ما ينفعش يزيد عن اللي اتصرف.')
  }
  return {
    ok: true,
    returns: back.map(({ line: { movement: m, returned }, qty }) => ({
      id: `${prefixOf(m.id)}${returned}-${qty}`,
      movement: {
        type: MOVEMENT_TYPES.RETURN,
        itemCode: m.itemCode,
        qty,
        businessDate: ctx.today,
        priceMinor: m.priceMinor,
        batchNo: null,
        expiry: null,
        docNumber: m.docNumber,
        reference: m.reference,
        note: null,
        supplier: null,
        source: { kind: 'manual', id: ctx.batchId },
        substituteFor:
          m.substituteFor === null ? null : { itemCode: m.substituteFor.itemCode, qty },
        reverses: null,
        reason: RETURN_REASON,
        deviceId: ctx.deviceId,
        createdBy: ctx.uid,
      },
    })),
  }
}
