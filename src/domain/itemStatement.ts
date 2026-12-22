/** كشف حركة صنف: one item between two days, as an auditor reads it. */
import { countedLines, variance } from './count'
import { cairoToday, toMillis } from './dates'
import type { CountRow } from './entry'
import type { HistoryEntry } from './itemHistory'

export type StatementRow =
  | { readonly kind: 'movement'; readonly entry: HistoryEntry }
  /** The item was counted and matched: no movement says so. */
  | (Match & { readonly balance: number })

interface Match {
  readonly kind: 'matched'
  readonly id: string
  readonly day: string
  readonly atMs: number
  readonly qty: number
}

export interface Statement {
  readonly opening: number
  readonly received: number
  readonly spent: number
  readonly closing: number
  readonly rows: readonly StatementRow[]
}

export interface StatementInput {
  readonly itemCode: string
  /** The whole history of the item, oldest first (`buildHistory`). */
  readonly history: readonly HistoryEntry[]
  readonly counts: readonly CountRow[]
  /** `YYYY-MM-DD`; empty means from the first movement. */
  readonly from: string
  readonly to: string
}

export function itemStatement(input: StatementInput): Statement {
  const { itemCode, history, counts, from, to } = input
  const before = history.filter((h) => h.movement.businessDate < from)
  const within = history.filter(
    (h) => h.movement.businessDate >= from && h.movement.businessDate <= to,
  )
  const matched = counts
    .filter((c) => c.status === 'posted')
    .flatMap((c): Match[] =>
      countedLines(c.lines)
        .filter((l) => l.itemCode === itemCode && variance(l) === 0)
        .map((l) => ({
          kind: 'matched',
          id: c.id,
          day: cairoToday(new Date(l.countedAtMs)),
          atMs: l.countedAtMs,
          qty: l.countedQty,
        })),
    )
    .filter((m) => m.day >= from && m.day <= to)
    .sort((a, b) => a.atMs - b.atMs)
  const opening = before.at(-1)?.balanceAfter ?? 0
  const sum = (sign: 1 | -1): number => within.reduce((n, h) => n + Math.max(0, sign * h.effect), 0)
  // Within its day, a match stands after what was posted before the item was counted.
  const rows: StatementRow[] = []
  let balance = opening
  let next = 0
  const matchesBefore = (m: HistoryEntry['movement'] | null): void => {
    for (; next < matched.length; next++) {
      const match = matched[next]!
      if (m !== null && match.day > m.businessDate) return
      // Not on the server yet: posted just now.
      const postedMs = m === null ? 0 : toMillis(m.postedAt) || Infinity
      if (m !== null && match.day === m.businessDate && match.atMs >= postedMs) return
      rows.push({ ...match, balance })
    }
  }
  for (const entry of within) {
    matchesBefore(entry.movement)
    rows.push({ kind: 'movement', entry })
    balance = entry.balanceAfter
  }
  matchesBefore(null)
  return { opening, received: sum(1), spent: sum(-1), closing: balance, rows }
}
