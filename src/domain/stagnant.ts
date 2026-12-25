/**
 * كشف الأصناف الراكدة: what sits on the shelf and nobody asks for. An item waits since it was last
 * issued, or since it came if it has not been issued since: restocking an empty shelf starts again,
 * adding to a full one does not.
 */
import { isLoan, loanSide } from './loan'
import { UNRECORDED_ISSUE } from './count'
import { toMillis } from './dates'
import type { MovementRow } from './entry'
import { effect } from './ledger'
import { OPENING_NOTE } from './reports'
import { MOVEMENT_TYPES, type Item } from './types'

export interface StagnantRow {
  readonly item: Item
  readonly balance: number
  readonly valueMinor: number
  /** The last issue that did not all come back; null when it never left the store. */
  readonly lastIssued: string | null
  /** The last purchase, and from whom: who might take it back. */
  readonly lastReceived: string | null
  readonly supplier: string
  /** The day it has been waiting since. */
  readonly since: string
  /** Whole months from then to today. */
  readonly months: number
  /** It was there when the records began, so it has waited at least that long. */
  readonly atLeast: boolean
}

/** How the workbook marks what a count found missing: written as an issue, but nobody took it. */
export const COUNT_LOSS_NOTE = 'تسوية عجز الجرد'

export const isImported = (m: MovementRow, note: string): boolean =>
  m.source.kind === 'import' && (m.note ?? '').trim() === note

/** Movements that still stand: neither a cancel nor something cancelled. */
function standing(movements: readonly MovementRow[]): MovementRow[] {
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  return movements.filter((m) => m.reverses === null && !reversed.has(m.id))
}

/** Whole months between two `YYYY-MM-DD` days. */
export function monthsBetween(from: string, to: string): number {
  const [y1 = 0, m1 = 0, d1 = 0] = from.split('-').map(Number)
  const [y2 = 0, m2 = 0, d2 = 0] = to.split('-').map(Number)
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0)
}

/** The first day the journal knows of: before it, nothing can be said to have waited. */
export const journalStart = (movements: readonly MovementRow[]): string | null =>
  standing(movements).reduce<string | null>(
    (first, m) => (first === null || m.businessDate < first ? m.businessDate : first),
    null,
  )

/** Borrowed boxes are new on the shelf, though they are written as a تسوية. */
const isBorrowed = (m: MovementRow): boolean =>
  isLoan(m) && m.reverses === null && loanSide(m.source.id ?? '') === 'borrowed'

/**
 * The day the shelf was last filled from empty, and stayed so. What came back of a batch is as if
 * it had not left; a settlement corrects the book, the boxes were there all along.
 */
function filledOn(own: readonly MovementRow[]): string | null {
  const issuedOn = new Map<string, string>()
  for (const m of own) {
    if (m.type === MOVEMENT_TYPES.ISSUE && m.source.id !== null)
      issuedOn.set(m.source.id, m.businessDate)
  }
  const byDay = new Map<string, { change: number; brought: boolean }>()
  for (const m of own) {
    const batchDay = m.type === MOVEMENT_TYPES.RETURN ? issuedOn.get(m.source.id ?? '') : undefined
    const day = batchDay ?? m.businessDate
    const known = byDay.get(day) ?? { change: 0, brought: false }
    byDay.set(day, {
      change: known.change + effect(m),
      brought:
        known.brought ||
        (batchDay === undefined &&
          (m.type !== MOVEMENT_TYPES.ADJUST || isBorrowed(m)) &&
          effect(m) > 0),
    })
  }
  let balance = 0
  let filled: string | null = null
  for (const [day, { change, brought }] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    const before = balance
    balance += change
    if (before <= 0 && balance > 0 && (brought || filled === null)) filled = day
  }
  return filled
}

/** An issue, or what a count says was one. */
const isIssue = (m: MovementRow): boolean =>
  (m.type === MOVEMENT_TYPES.ISSUE && !isImported(m, COUNT_LOSS_NOTE)) ||
  (m.type === MOVEMENT_TYPES.ADJUST && m.qty < 0 && m.reason?.trim() === UNRECORDED_ISSUE)

/** The last day pieces left for good: an issue brought back whole was not used. */
function lastIssue(own: readonly MovementRow[]): string | null {
  const back = new Map<string, number>()
  for (const m of own) {
    if (m.type === MOVEMENT_TYPES.RETURN && m.source.id !== null)
      back.set(m.source.id, (back.get(m.source.id) ?? 0) + m.qty)
  }
  const out = new Map<string, { day: string; qty: number }>()
  for (const m of own) {
    if (!isIssue(m)) continue
    const key = m.type === MOVEMENT_TYPES.ISSUE ? (m.source.id ?? m.id) : m.id
    out.set(key, { day: m.businessDate, qty: (out.get(key)?.qty ?? 0) + Math.abs(m.qty) })
  }
  return [...out].reduce<string | null>(
    (last, [id, o]) =>
      o.qty > (back.get(id) ?? 0) && (last === null || o.day > last) ? o.day : last,
    null,
  )
}

const isLater = (a: MovementRow, b: MovementRow): boolean =>
  a.businessDate === b.businessDate
    ? toMillis(a.postedAt) > toMillis(b.postedAt)
    : a.businessDate > b.businessDate

export interface StagnantInput {
  readonly rows: readonly { readonly item: Item; readonly balance: number }[]
  readonly movements: readonly MovementRow[]
  readonly today: string
  /** Listed from this many whole months of waiting. */
  readonly atLeast: number
}

/** Items in stock that have waited, stopped ones too, the most money first. */
export function stagnantItems(input: StagnantInput): StagnantRow[] {
  const { rows, movements, today, atLeast } = input
  const live = new Map<string, MovementRow[]>()
  for (const m of standing(movements)) {
    const own = live.get(m.itemCode)
    if (own) own.push(m)
    else live.set(m.itemCode, [m])
  }
  return rows
    .flatMap(({ item, balance }): StagnantRow[] => {
      const own = live.get(item.code) ?? []
      const filled = filledOn(own)
      if (balance <= 0 || filled === null) return []
      const lastIssued = lastIssue(own)
      const since = lastIssued !== null && lastIssued > filled ? lastIssued : filled
      const months = monthsBetween(since, today)
      if (months < atLeast) return []
      const bought = own
        .filter((m) => m.type === MOVEMENT_TYPES.ADD && !isImported(m, OPENING_NOTE))
        .reduce<MovementRow | null>(
          (last, m) => (last === null || isLater(m, last) ? m : last),
          null,
        )
      return [
        {
          item,
          balance,
          valueMinor: balance * item.priceMinor,
          lastIssued,
          lastReceived: bought?.businessDate ?? null,
          supplier: bought?.supplier?.trim() || item.supplier,
          since,
          months,
          atLeast:
            since === filled &&
            own.some((m) => m.businessDate === since && isImported(m, OPENING_NOTE)),
        },
      ]
    })
    .sort((a, b) => b.valueMinor - a.valueMinor || a.since.localeCompare(b.since))
}
