/**
 * A number that looks mistyped: many times more pieces than the item ever moved in one document, or
 * a price far from the one before. A posted document is never edited, so it is asked about first.
 */
import type { MovementRow } from './entry'
import { isOpening } from './reports'
import { MOVEMENT_TYPES } from './types'

/** Fewer pieces than this are never asked about. */
const MIN_PIECES = 10
/** Asked about above this many times the most seen. */
const TIMES_PIECES = 4
/** Below this many earlier documents there is no "usual" to speak of. */
const MIN_DOCUMENTS = 2
const TIMES_PRICE = 2

/** A workbook row has no document of its own: the rows of one day under one number are one. */
function documentOf(m: MovementRow): string {
  if (m.source.id !== null) return m.source.id
  return m.docNumber === null ? m.id : `${m.businessDate}:${m.docNumber}`
}

/** The most pieces of each item in one earlier standing document of a kind. */
export function usualPieces(
  movements: readonly MovementRow[],
  kind: typeof MOVEMENT_TYPES.ADD | typeof MOVEMENT_TYPES.ISSUE,
): ReadonlyMap<string, number> {
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  const stands = (m: MovementRow): boolean => m.reverses === null && !reversed.has(m.id)
  const documents = new Map<string, Map<string, number>>()
  const add = (m: MovementRow, key: string, qty: number): void => {
    const own = documents.get(m.itemCode) ?? new Map<string, number>()
    own.set(key, (own.get(key) ?? 0) + qty)
    documents.set(m.itemCode, own)
  }
  for (const m of movements) {
    if (m.type !== kind || !stands(m) || isOpening(m)) continue
    add(m, documentOf(m), m.qty)
  }
  // What came back of a batch did not go out: a mistyped batch put right by a return is not usual.
  if (kind === MOVEMENT_TYPES.ISSUE) {
    for (const m of movements) {
      if (m.type !== MOVEMENT_TYPES.RETURN || !stands(m) || m.source.id === null) continue
      if (documents.get(m.itemCode)?.has(m.source.id)) add(m, m.source.id, -m.qty)
    }
  }
  return new Map(
    [...documents]
      .filter(([, own]) => own.size >= MIN_DOCUMENTS)
      .map(([code, own]) => [code, Math.max(...own.values())]),
  )
}

export const isUnusualPieces = (qty: number, usual: number | undefined): boolean =>
  usual !== undefined && qty >= MIN_PIECES && qty > TIMES_PIECES * usual

/** Twice the price or half of it: a zero too many or too few, or the price of a whole box. */
export const isUnusualPrice = (price: number, before: number): boolean =>
  price > 0 && before > 0 && (price >= TIMES_PRICE * before || price * TIMES_PRICE <= before)
