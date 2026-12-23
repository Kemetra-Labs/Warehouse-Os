/**
 * ورقة آخر اليوم: every piece that came in, went out or came back on one day, for the file and a
 * signature. It goes by the date on the documents. What the date hides is told apart: a document
 * that reached the server on a later day, and one that reached it on this day under another date.
 */
import { cairoToday, toMillis } from './dates'
import { countedLines, scopeLabel } from './count'
import type { CountRow, IssueRow, MovementRow } from './entry'
import { describeDocument, type DocumentInfo } from './itemHistory'
import { ltr } from './itemLabel'
import { isLoan } from './loan'
import { effect } from './ledger'
import { isOpening } from './reports'
import { MOVEMENT_TYPES } from './types'

export const DAY_GROUPS = ['received', 'issued', 'returned', 'adjusted', 'cancelled'] as const
export type DayGroup = (typeof DAY_GROUPS)[number]

export interface DayLine {
  readonly id: string
  readonly itemCode: string
  readonly document: DocumentInfo
  /** The company or the representative; empty when there is none. */
  readonly party: string
  /** As written on the document; signed for a settlement and a cancel. */
  readonly qty: number
  readonly valueMinor: number
  /** The item's balance when the day ended. */
  readonly balance: number
  /** The day it was cancelled, when that was later than this one. */
  readonly cancelledOn: string | null
  /** For a cancel: the day of the document it cancels. */
  readonly originalDay: string | null
  /** For a cancel: why. */
  readonly cancelReason: string | null
  /** The item asked for, when this went out in its place. */
  readonly substituteFor: string | null
}

export interface DayDocument extends DocumentInfo {
  readonly key: string
  /** The date written on it. */
  readonly day: string
}

export interface DaySheet {
  readonly groups: Readonly<Record<DayGroup, readonly DayLine[]>>
  /** Counts of the day that found every item as the book has it: no movement tells of them. */
  readonly matched: readonly DayDocument[]
  /** Posted and cancelled on the day: in none of the figures. */
  readonly undone: readonly DayDocument[]
  /** Dated on the day, but reached the server after it had ended. */
  readonly late: readonly DayDocument[]
  /** Reached the server on the day under another date: not on the sheet. */
  readonly elsewhere: readonly DayDocument[]
  /** Dated before the day, but reached the server after it: they changed balances on the sheet. */
  readonly rebalanced: readonly DayDocument[]
}

export interface DayInput {
  readonly movements: readonly MovementRow[]
  readonly issueBatches: readonly IssueRow[]
  readonly counts: readonly CountRow[]
  /** `YYYY-MM-DD` */
  readonly day: string
}

const GROUP_OF: Readonly<Record<MovementRow['type'], DayGroup>> = {
  [MOVEMENT_TYPES.ADD]: 'received',
  [MOVEMENT_TYPES.ISSUE]: 'issued',
  [MOVEMENT_TYPES.RETURN]: 'returned',
  [MOVEMENT_TYPES.ADJUST]: 'adjusted',
}

/** A document named on its own: a settlement by its item too, a count without one item's reason. */
function nameOf(m: MovementRow): DocumentInfo {
  const info = describeDocument(m)
  if (m.source.kind === 'count') return { ...info, label: 'جرد' }
  if (m.source.kind !== 'manual' || m.source.id !== null) return info
  const qty = m.type === MOVEMENT_TYPES.ADJUST && m.qty > 0 ? `+${m.qty}` : String(m.qty)
  const what = `صنف ${ltr(m.itemCode)}، الكمية ${ltr(qty)}`
  return { ...info, label: [info.label, what].filter((t) => t !== '').join(' · ') }
}

const DAY_MS = 86_400_000

/**
 * Whether the server got it before the day (-1), on it (0) or after it (1). One written offline can
 * be got after the day it was written on. The workbook, and one with no time yet, count as in time.
 */
function arrivalFor(
  day: string,
): (m: { readonly postedAt?: unknown; readonly source?: MovementRow['source'] }) => -1 | 0 | 1 {
  const start = Date.parse(`${day}T00:00:00Z`)
  return (m) => {
    const ms = toMillis(m.postedAt)
    if (m.source?.kind === 'import' || ms === 0) return -1
    // Far from the day there is no need to ask for the Cairo date, which is slow.
    if (ms < start - DAY_MS) return -1
    if (ms > start + 2 * DAY_MS) return 1
    const got = cairoToday(new Date(ms))
    return got < day ? -1 : got === day ? 0 : 1
  }
}

export function daySheet({ movements, issueBatches, counts, day }: DayInput): DaySheet {
  const byId = new Map(movements.map((m) => [m.id, m]))
  const cancelDay = new Map<string, string>()
  const balances = new Map<string, number>()
  for (const m of movements) {
    if (m.reverses !== null) cancelDay.set(m.reverses, m.businessDate)
    if (m.businessDate <= day) balances.set(m.itemCode, (balances.get(m.itemCode) ?? 0) + effect(m))
  }
  const reps = new Map(issueBatches.map((b) => [b.id, b.rep.trim()]))

  const own = movements
    .filter((m) => m.businessDate === day && !isOpening(m))
    .sort(
      (a, b) =>
        // Not on the server yet: posted just now.
        (toMillis(a.postedAt) || Number.MAX_SAFE_INTEGER) -
          (toMillis(b.postedAt) || Number.MAX_SAFE_INTEGER) ||
        a.id.localeCompare(b.id, undefined, { numeric: true }),
    )
  const originalOf = (m: MovementRow): MovementRow | undefined =>
    m.reverses === null ? undefined : byId.get(m.reverses)
  const inDay = (m: MovementRow | undefined): boolean => m?.businessDate === day
  const undone = own.filter((m) => cancelDay.get(m.id) === day)
  const stand = own.filter((m) => cancelDay.get(m.id) !== day && !inDay(originalOf(m)))

  /** Each document once; a cancel is told by what it cancels, since it names nothing itself. */
  const documentsOf = (of: readonly MovementRow[]): DayDocument[] => {
    const out = new Map<string, DayDocument>()
    for (const m of of) {
      const key = [
        m.reverses === null ? '' : 'cancel',
        m.source.kind,
        m.source.id ?? m.id,
        // A loan and what was paid back of it share the id: each permit is its own document, told
        // by its lines' ids less the line, since two offline devices can give one number twice.
        isLoan(m) ? (m.reverses ?? m.id).replace(/-L?[0-9]+$/, '') : '',
        m.businessDate,
      ].join()
      if (out.has(key)) continue
      const { label, link } = nameOf(originalOf(m) ?? m)
      const told = m.reverses === null ? label : `إلغاء ${label}`
      out.set(key, { key, day: m.businessDate, label: told, link })
    }
    return [...out.values()]
  }
  const arrival = arrivalFor(day)
  const isLate = (m: MovementRow | undefined): boolean => m !== undefined && arrival(m) === 1
  // The late cancel of something posted in time counts too: a sheet printed that day still had it.
  const late = own.filter((m) =>
    inDay(originalOf(m)) ? isLate(m) && !isLate(originalOf(m)) : isLate(m) && !undone.includes(m),
  )
  const shown = new Set(stand.map((m) => m.itemCode))
  const settling = new Set(movements.flatMap((m) => (m.source.kind === 'count' ? m.source.id : [])))

  const groups: Record<DayGroup, DayLine[]> = {
    received: [],
    issued: [],
    returned: [],
    adjusted: [],
    cancelled: [],
  }
  for (const m of stand) {
    // A cancel names nothing itself: it is told by the document it cancels.
    const told = originalOf(m) ?? m
    const group = m.reverses === null ? GROUP_OF[m.type] : 'cancelled'
    groups[group].push({
      id: m.id,
      itemCode: m.itemCode,
      document: describeDocument(told),
      party:
        told.supplier?.trim() || (told.source.id === null ? '' : (reps.get(told.source.id) ?? '')),
      qty: m.qty,
      valueMinor: m.qty * m.priceMinor,
      balance: balances.get(m.itemCode) ?? 0,
      cancelledOn: cancelDay.get(m.id) ?? null,
      originalDay: told === m ? null : told.businessDate,
      cancelReason: m.reverses === null ? null : m.reason,
      substituteFor: m.substituteFor?.itemCode ?? null,
    })
  }
  // A count that matched writes no movement, so it is named and dated from the count itself.
  const matched = counts.filter(
    (c) => c.status === 'posted' && c.businessDate === day && !settling.has(c.id),
  )
  const countNamed = (c: CountRow): DayDocument => ({
    key: c.id,
    day,
    label: `جرد ${scopeLabel(c.scope)} · ${countedLines(c.lines).length} صنف اتعدّ`,
    link: `/count/${c.id}`,
  })
  const older = movements.filter((m) => m.businessDate < day && shown.has(m.itemCode) && isLate(m))
  // A document and its cancel that came together changed nothing.
  const came = new Set(older.map((m) => m.id))
  const nothing = new Set(
    older.flatMap((m) => (m.reverses !== null && came.has(m.reverses) ? [m.id, m.reverses] : [])),
  )

  return {
    groups,
    matched: matched.map(countNamed),
    undone: documentsOf(undone),
    late: [...documentsOf(late), ...matched.filter((c) => arrival(c) === 1).map(countNamed)],
    elsewhere: documentsOf(movements.filter((m) => m.businessDate !== day && arrival(m) === 0)),
    rebalanced: documentsOf(older.filter((m) => !nothing.has(m.id))),
  }
}

export const piecesOf = (lines: readonly DayLine[]): number => lines.reduce((n, l) => n + l.qty, 0)

export const valueOf = (lines: readonly DayLine[]): number =>
  lines.reduce((n, l) => n + l.valueMinor, 0)
