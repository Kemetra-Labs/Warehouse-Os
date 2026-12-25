/**
 * When the workbook can be let go. Each comparison with it is kept, one per week, so the weeks in
 * which the program and the workbook agreed can be counted. It is no document and moves no stock.
 */
import { z } from 'zod'
import type { ParityReport } from '../excel/parity'

/** The weeks that must match before the workbook can be let go. */
export const WEEKS_TO_RETIRE = 4

const DAY_MS = 24 * 60 * 60 * 1000
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const parityWeekSchema = z.object({
  /** The Saturday the week begins on. */
  id: day,
  /** The day of the week's last comparison. */
  day,
  /** Items compared, and those whose balance is the workbook's. */
  total: z.number().int().min(0),
  matched: z.number().int().min(0),
  /** Movements the program held that did not come from the workbook. */
  moved: z.number().int().min(0),
})
export type ParityWeek = z.infer<typeof parityWeekSchema>

/** The Saturday on or before a day. */
export function weekOf(iso: string): string {
  const at = Date.parse(`${iso}T00:00:00Z`)
  const sinceSaturday = (new Date(at).getUTCDay() + 1) % 7
  return new Date(at - sinceSaturday * DAY_MS).toISOString().slice(0, 10)
}

export function parityWeek(
  report: Pick<ParityReport, 'total' | 'balanceMatched'>,
  movements: readonly { readonly source: { readonly kind: string } }[],
  today: string,
): ParityWeek {
  return {
    id: weekOf(today),
    day: today,
    total: report.total,
    matched: report.balanceMatched,
    moved: movements.filter((m) => m.source.kind !== 'import').length,
  }
}

/** `idle`: it matched, with nothing recorded since the last week that counted. It proves nothing. */
export type WeekState = 'counted' | 'idle' | 'different'

export interface Retirement {
  /** Newest first. */
  readonly weeks: readonly { readonly week: ParityWeek; readonly state: WeekState }[]
  /** Weeks that count since the last one with a difference. */
  readonly count: number
  readonly ready: boolean
  /** Whether this week has its comparison. */
  readonly comparedThisWeek: boolean
}

/**
 * A difference starts the count again. A week with no comparison neither counts nor breaks: balances
 * add up, so a later match covers its movements too.
 */
export function retirement(rows: readonly ParityWeek[], today: string): Retirement {
  let count = 0
  let covered = 0
  const weeks = [...rows]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((week) => {
      const same = week.total > 0 && week.matched === week.total
      const state: WeekState = !same ? 'different' : week.moved > covered ? 'counted' : 'idle'
      if (state === 'different') count = 0
      if (state === 'counted') {
        count += 1
        covered = week.moved
      }
      return { week, state }
    })
    .reverse()
  const current = weekOf(today)
  return {
    weeks,
    count,
    ready: count >= WEEKS_TO_RETIRE,
    comparedThisWeek: rows.some((r) => r.id === current),
  }
}
