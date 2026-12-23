/**
 * The stock count (الجرد), purely. Each counted item keeps what the hand counted and what the
 * ledger said at that moment; the difference is what the count changes. So stock that moves after
 * an item was counted is never undone, and the store need not stop while it is counted.
 *
 * An item nobody counted is not zero: it is left out, and its balance stays as it was.
 */
import { cairoToday } from './dates'
import type { PlannedMovement } from './receipt'
import { MOVEMENT_TYPES, type CountBody, type CountLine } from './types'

export interface CountDraft {
  /** The day the count was started, `YYYY-MM-DD`. */
  readonly businessDate: string
  /** The category being counted; empty means the whole store. */
  readonly scope: string
  readonly lines: readonly CountLine[]
}

/** A line somebody counted (a cleared one keeps its place with a null count). */
export type CountedLine = CountLine & { readonly countedQty: number }

export const DEFAULT_COUNT_REASON = 'فرق جرد'
/** A count's difference that was an issue nobody wrote down. */
export const UNRECORDED_ISSUE = 'اتصرف من غير تسجيل'

/** What usually explains a difference. The first one is the default. */
export const COUNT_REASONS: readonly string[] = [
  DEFAULT_COUNT_REASON,
  'تالف',
  UNRECORDED_ISSUE,
  'استلام ما اتسجّلش',
  'غلط في تسجيل قديم',
]

export const newCountDraft = (scope: string, today: string): CountDraft => ({
  businessDate: today,
  scope,
  lines: [],
})

const DAILY = 'daily:'

/** The scope of a short daily count: the items chosen for it, kept in the count itself. */
export const dailyScope = (codes: readonly string[]): string => DAILY + JSON.stringify(codes)

/** The items of a daily count; null for a count of the store or of a category. */
export function dailyCodes(scope: string): readonly string[] | null {
  if (!scope.startsWith(DAILY)) return null
  try {
    const codes: unknown = JSON.parse(scope.slice(DAILY.length))
    return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string') : []
  } catch {
    return []
  }
}

export const scopeLabel = (scope: string): string => {
  if (dailyCodes(scope) !== null) return 'عدّ يومي'
  return scope === '' ? 'المخزن كله' : scope
}

export const isCounted = (line: CountLine): line is CountedLine => line.countedQty !== null

export const countedLines = (lines: readonly CountLine[]): CountedLine[] => lines.filter(isCounted)

export const variance = (line: CountedLine): number => line.countedQty - line.bookQty

export interface BookMark {
  readonly bookMoves: number
  readonly bookSum: number
}

/** A number for a movement id (FNV-1a, 32 bits). */
function idNumber(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Names a set of movements in two numbers. Movements are never deleted, so with this mark of an
 * item's movements at the counting, the ones that came after can be told without any clock.
 */
export function bookMark(movements: readonly { readonly id: string }[]): BookMark {
  const bookSum = movements.reduce((sum, m) => (sum + idNumber(m.id)) >>> 0, 0)
  return { bookMoves: movements.length, bookSum }
}

export interface CountMoment extends BookMark {
  /** The item's balance in the ledger now. */
  readonly bookQty: number
  readonly priceMinor: number
  readonly nowMs: number
}

/**
 * Writes what was counted of one item, with the balance of this moment beside it. Null clears it:
 * the item is uncounted again. (The line stays, so another device learns that it was cleared.)
 */
export function setCount(
  draft: CountDraft,
  itemCode: string,
  countedQty: number | null,
  now: CountMoment,
): CountDraft {
  const known = draft.lines.find((l) => l.itemCode === itemCode)
  if (!known && countedQty === null) return draft
  const line: CountLine = {
    itemCode,
    countedQty,
    bookQty: now.bookQty,
    bookMoves: now.bookMoves,
    bookSum: now.bookSum,
    priceMinor: now.priceMinor,
    // Always after the line it replaces, whatever the clock says.
    countedAtMs: Math.max(now.nowMs, (known?.countedAtMs ?? 0) + 1),
    reason: known?.reason ?? null,
  }
  return {
    ...draft,
    lines: known
      ? draft.lines.map((l) => (l.itemCode === itemCode ? line : l))
      : [...draft.lines, line],
  }
}

export function setCountReason(draft: CountDraft, itemCode: string, reason: string): CountDraft {
  return {
    ...draft,
    lines: draft.lines.map((l) =>
      l.itemCode === itemCode ? { ...l, reason, countedAtMs: l.countedAtMs + 1 } : l,
    ),
  }
}

/** The later of two lines of one item. A tie falls the same way on every device. */
function isLater(a: CountLine, b: CountLine): boolean {
  if (a.countedAtMs !== b.countedAtMs) return a.countedAtMs > b.countedAtMs
  const key = (l: CountLine) => JSON.stringify([l.countedQty, l.bookQty, l.priceMinor, l.reason])
  return key(a) > key(b)
}

/** One line per item: the latest, whatever order they come in. */
export function latestLines(lines: readonly CountLine[]): CountLine[] {
  const latest = new Map<string, CountLine>()
  for (const l of lines) {
    const known = latest.get(l.itemCode)
    if (!known || isLater(l, known)) latest.set(l.itemCode, l)
  }
  return [...latest.values()]
}

/**
 * Two copies of one count, item by item, the later line of each: the phone and the laptop can
 * count different shelves of the same count without wiping each other's work.
 */
export function mergeCounts(a: CountDraft, b: CountDraft): CountDraft {
  return { ...a, lines: latestLines([...a.lines, ...b.lines]) }
}

/** The lines of `ahead` that the store does not have yet: all that a save needs to write. */
export function newLines(stored: CountDraft | null, ahead: CountDraft): CountLine[] {
  const known = new Map(stored?.lines.map((l) => [l.itemCode, l]))
  return ahead.lines.filter((l) => {
    const old = known.get(l.itemCode)
    return !old || isLater(l, old)
  })
}

export interface CountSummary {
  readonly counted: number
  readonly matched: number
  /** Pieces found beyond the book, and missing from it. */
  readonly surplus: number
  readonly shortage: number
  readonly differences: number
  /** Differences × price, signed. */
  readonly valueMinor: number
}

export function countSummary(lines: readonly CountLine[]): CountSummary {
  const counted = countedLines(lines)
  const diffs = counted.map((l) => ({ diff: variance(l), price: l.priceMinor }))
  const sum = (of: (d: (typeof diffs)[number]) => number): number =>
    diffs.reduce((n, d) => n + of(d), 0)
  return {
    counted: counted.length,
    matched: diffs.filter((d) => d.diff === 0).length,
    surplus: sum((d) => Math.max(0, d.diff)),
    shortage: sum((d) => Math.max(0, -d.diff)),
    differences: diffs.filter((d) => d.diff !== 0).length,
    valueMinor: sum((d) => d.diff * d.price),
  }
}

export interface CountContext {
  readonly id: string
  readonly uid: string
  readonly deviceId: string
}

/**
 * The day the last item was counted: the difference belongs to it, not to the day of posting.
 * Never after `today`: a device whose clock runs ahead must not date it in the future.
 */
export function countDay(draft: CountDraft, today: string): string {
  const last = countedLines(draft.lines).reduce((ms, l) => Math.max(ms, l.countedAtMs), 0)
  const day = last === 0 ? draft.businessDate : cairoToday(new Date(last))
  return day > today ? today : day
}

/** The count as posted: only what was counted, by code, each difference with its reason. */
export function countBody(draft: CountDraft, today: string): CountBody {
  const lines = countedLines(draft.lines)
    .map((l) => ({
      ...l,
      reason: variance(l) === 0 ? null : (l.reason ?? DEFAULT_COUNT_REASON),
    }))
    .sort((a, b) => a.itemCode.localeCompare(b.itemCode))
  return { businessDate: countDay(draft, today), scope: draft.scope, lines }
}

/** One signed تسوية per difference. An item that matched writes nothing. */
export function countMovements(body: CountBody, ctx: CountContext): PlannedMovement[] {
  return countedLines(body.lines)
    .filter((l) => variance(l) !== 0)
    .map((l) => ({
      id: `${ctx.id}-${l.itemCode}`,
      data: {
        type: MOVEMENT_TYPES.ADJUST,
        itemCode: l.itemCode,
        qty: variance(l),
        businessDate: body.businessDate,
        priceMinor: l.priceMinor,
        batchNo: null,
        expiry: null,
        docNumber: null,
        reference: 'جرد',
        note: null,
        supplier: null,
        source: { kind: 'count' as const, id: ctx.id },
        substituteFor: null,
        reverses: null,
        reason: l.reason ?? DEFAULT_COUNT_REASON,
        deviceId: ctx.deviceId,
        createdBy: ctx.uid,
      },
    }))
}
