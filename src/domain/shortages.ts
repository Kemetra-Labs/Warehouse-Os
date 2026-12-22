/**
 * كشف العجز والبدائل: what was asked for and was not in the store. A posted batch is always covered,
 * so a missing piece shows in one of two ways: a substitute went out in its place, or the item went
 * below zero with a reason. What came back later does not undo it: it was missing on the day.
 */
import type { IssueRow, MovementRow } from './entry'
import { MOVEMENT_TYPES, type Item } from './types'

export interface UsedSubstitute {
  readonly itemCode: string
  readonly qty: number
}

export interface ShortageRow {
  readonly item: Item
  /** The batches in which it was missing. */
  readonly batches: number
  /** Pieces of it that a substitute covered. */
  readonly substituted: number
  readonly substitutes: readonly UsedSubstitute[]
  /** Batches with a written reason for issuing it below zero. */
  readonly belowZero: number
  readonly reasons: readonly string[]
  /** What the substitutes cost above (or below) the item itself that day, before any return. */
  readonly differenceMinor: number
  readonly balance: number
}

export interface ShortageInput {
  readonly rows: readonly { readonly item: Item; readonly balance: number }[]
  readonly movements: readonly MovementRow[]
  readonly issueBatches: readonly IssueRow[]
  /** `YYYY-MM-DD`, both included. */
  readonly from: string
  readonly to: string
}

interface Sums {
  readonly batches: Set<string>
  readonly substitutes: Map<string, number>
  readonly belowZero: Set<string>
  readonly reasons: Set<string>
  differenceMinor: number
}

/** The items that were missing in the period, the most often missing first. */
export function shortages(input: ShortageInput): ShortageRow[] {
  const { rows, movements, issueBatches, from, to } = input
  const within = (day: string): boolean => day >= from && day <= to
  const posted = new Map(
    issueBatches
      .filter((b) => b.status === 'posted' && within(b.businessDate))
      .map((b) => [b.id, b]),
  )
  const sums = new Map<string, Sums>()
  const sumsOf = (code: string): Sums => {
    const known = sums.get(code)
    if (known) return known
    const fresh: Sums = {
      batches: new Set(),
      substitutes: new Map(),
      belowZero: new Set(),
      reasons: new Set(),
      differenceMinor: 0,
    }
    sums.set(code, fresh)
    return fresh
  }

  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ISSUE || m.substituteFor === null) continue
    const batch = m.source.id === null ? undefined : posted.get(m.source.id)
    if (!batch) continue
    const missing = m.substituteFor.itemCode
    const own = sumsOf(missing)
    own.batches.add(batch.id)
    own.substitutes.set(m.itemCode, (own.substitutes.get(m.itemCode) ?? 0) + m.qty)
    const price = batch.requested.find((r) => r.itemCode === missing)?.priceMinor
    if (price !== undefined) own.differenceMinor += m.qty * (m.priceMinor - price)
  }
  for (const batch of posted.values()) {
    for (const line of batch.issued) {
      const reason = line.negativeReason?.trim() ?? ''
      if (reason === '') continue
      const own = sumsOf(line.itemCode)
      own.batches.add(batch.id)
      own.belowZero.add(batch.id)
      own.reasons.add(reason)
    }
  }

  return rows
    .flatMap(({ item, balance }): ShortageRow[] => {
      const own = sums.get(item.code)
      if (!own) return []
      const substitutes = [...own.substitutes]
        .map(([itemCode, qty]) => ({ itemCode, qty }))
        .sort((a, b) => b.qty - a.qty || a.itemCode.localeCompare(b.itemCode))
      return [
        {
          item,
          batches: own.batches.size,
          substituted: substitutes.reduce((n, s) => n + s.qty, 0),
          substitutes,
          belowZero: own.belowZero.size,
          reasons: [...own.reasons],
          differenceMinor: own.differenceMinor,
          balance,
        },
      ]
    })
    .sort(
      (a, b) => b.batches - a.batches || b.substituted - a.substituted || a.item.page - b.item.page,
    )
}
