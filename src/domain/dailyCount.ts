/**
 * العدّ اليومي: a few items to count each day instead of the whole store at once. The ones most
 * likely to be wrong or to matter come first: those below zero, those not counted for longest, those
 * that move most, and those that are worth most.
 */
import { dailyCodes } from './count'
import { MOVEMENT_TYPES, type CountBody, type Item, type Movement } from './types'

export const DAILY_COUNT_SIZE = 8
/** Counted within these days: left alone, unless its balance is below zero. */
const RESTED_DAYS = 7
/** How far back a movement says an item is in use, and past which a count is as old as none. */
const WINDOW_DAYS = 90

export interface DailyInput {
  readonly rows: readonly { readonly item: Item; readonly balance: number }[]
  readonly movements: readonly Pick<Movement, 'itemCode' | 'type' | 'businessDate'>[]
  readonly counts: readonly (Pick<CountBody, 'businessDate' | 'lines'> & {
    readonly status: string
  })[]
  /** `YYYY-MM-DD` */
  readonly today: string
  readonly size?: number
}

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** The codes to count today, in the order of the shelf's pages. */
export function pickDaily(input: DailyInput): string[] {
  const { rows, movements, counts, today, size = DAILY_COUNT_SIZE } = input
  const counted = new Map<string, string>()
  for (const c of counts) {
    if (c.status === 'cancelled') continue
    for (const l of c.lines) {
      // An open count already has the item in hand.
      if (l.countedQty === null) continue
      const day = c.status === 'draft' ? today : c.businessDate
      if (day > (counted.get(l.itemCode) ?? '')) counted.set(l.itemCode, day)
    }
  }
  const moves = new Map<string, number>()
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ISSUE) continue
    if (daysBetween(m.businessDate, today) > WINDOW_DAYS) continue
    moves.set(m.itemCode, (moves.get(m.itemCode) ?? 0) + 1)
  }
  const candidates = rows.filter(({ item, balance }) => {
    if (balance === 0 && !moves.has(item.code)) return false
    if (!item.active && balance === 0) return false
    const last = counted.get(item.code)
    return balance < 0 || last === undefined || daysBetween(last, today) >= RESTED_DAYS
  })
  const worth = (r: DailyInput['rows'][number]): number =>
    Math.max(0, r.balance) * r.item.priceMinor
  const mostMoves = Math.max(1, ...candidates.map((r) => moves.get(r.item.code) ?? 0))
  const mostWorth = Math.max(1, ...candidates.map(worth))
  const score = (r: DailyInput['rows'][number]): number => {
    const last = counted.get(r.item.code)
    const age =
      last === undefined ? 1 : Math.min(daysBetween(last, today), WINDOW_DAYS) / WINDOW_DAYS
    return (
      (r.balance < 0 ? 4 : 0) +
      2 * age +
      (moves.get(r.item.code) ?? 0) / mostMoves +
      worth(r) / mostWorth
    )
  }
  return candidates
    .map((r) => ({ r, score: score(r) }))
    .sort((a, b) => b.score - a.score || a.r.item.code.localeCompare(b.r.item.code))
    .slice(0, size)
    .sort((a, b) => a.r.item.page - b.r.item.page || a.r.item.code.localeCompare(b.r.item.code))
    .map(({ r }) => r.item.code)
}

/** The daily count of a day, if one was started: there is one a day. */
export const dailyOf = <
  T extends { readonly scope: string; readonly businessDate: string; readonly status: string },
>(
  counts: readonly T[],
  day: string,
): T | undefined =>
  counts.find(
    (c) => c.businessDate === day && c.status !== 'cancelled' && dailyCodes(c.scope) !== null,
  )
