/**
 * كشف العجز المتكرر: the items that came up short in two counts or more, what the book moved of them
 * between one count and the next, and what in the journal can explain each shortage. It points at
 * where to look; it never says who or why for certain.
 */
import { bookMark, countedLines, UNRECORDED_ISSUE, variance, type CountedLine } from './count'
import { cairoToday, toMillis } from './dates'
import type { CountRow, IssueRow, MovementRow } from './entry'
import { effect, withoutCancelled } from './ledger'
import { isLoan } from './loan'
import { COUNT_LOSS_NOTE, isImported } from './stagnant'
import { isSupplierReturn } from './supplierReturn'
import { MOVEMENT_TYPES, type Item } from './types'

export type Clue =
  /** Another item of its category was over by the same number in the same count. */
  | { readonly kind: 'swap'; readonly itemCode: string }
  /** The count before or after found the same number over: one of the two counted wrong. */
  | { readonly kind: 'found'; readonly day: string; readonly countId: string }
  /** Pieces that went out before the count and were written after it, enough to cover the shortage. */
  | { readonly kind: 'late'; readonly qty: number }
  /** Receipts the count had on its book, cancelled after it: enough pieces that may never have come. */
  | { readonly kind: 'receipt'; readonly qty: number }
  /** The reason written in the count is a wrong or a missing record. */
  | { readonly kind: 'said'; readonly reason: string }
  | { readonly kind: 'damaged' }

export interface IssuedBetween {
  readonly id: string
  readonly batchId: string | null
  readonly day: string
  readonly label: string
  readonly rep: string
  readonly permits: readonly string[]
  readonly qty: number
  /** Cancelled after the count: the count still had it off the book. */
  readonly cancelled: boolean
}

/** From one count to the next: `start + received + returned - issued + other` is the book. */
export interface Between {
  /** The day of the count before; null when this one is the first. */
  readonly since: string | null
  /** What that count found. */
  readonly start: number
  readonly received: number
  readonly returned: number
  readonly issued: number
  /** Settlements, loans, returns to a company, cancels of older documents. */
  readonly other: number
  readonly issues: readonly IssuedBetween[]
}

export interface Shortage {
  readonly key: string
  /** Null for a count of the old workbook, which kept only what it wrote off. */
  readonly countId: string | null
  readonly day: string
  readonly book: number
  readonly counted: number
  readonly short: number
  readonly reason: string | null
  readonly between: Between
  readonly clues: readonly Clue[]
}

/**
 * `recording`: every shortage has a sign of a wrong record or count. `damaged`: each was written as
 * damage. `explained`: each has an answer, but not one kind, or only another item over by as many,
 * which can be chance. `partly`: some have one.
 */
export type Verdict = 'recording' | 'damaged' | 'explained' | 'partly' | 'unexplained'

export interface RepeatedShortage {
  readonly item: Item
  /** The counts of the period that had the item, short or not. */
  readonly counts: number
  /** Oldest first, two at least. */
  readonly shortages: readonly Shortage[]
  readonly pieces: number
  /** At the price of each count. */
  readonly valueMinor: number
  /** Shortages that something can explain. */
  readonly explained: number
  readonly verdict: Verdict
  /** The last count found it whole. */
  readonly matchedLast: boolean
}

export interface RepeatedInput {
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly counts: readonly CountRow[]
  readonly issueBatches: readonly IssueRow[]
  /** Counts of this day and later. */
  readonly from: string
}

/** One item in one count. */
interface Seen {
  readonly count: CountRow | null
  readonly day: string
  readonly atMs: number
  readonly book: number
  readonly counted: number
  readonly priceMinor: number
  readonly reason: string | null
  /** The movements its book balance was made of. */
  readonly known: ReadonlySet<string>
  /** The review put a correction in its book that `known` does not have. */
  readonly corrected: boolean
  /** False when `known` is only what the clock says. */
  readonly sure: boolean
  /** It did not know what a count before it had written off, so its book here is worked out. */
  readonly blind: boolean
  /** The movements that settled it. */
  readonly settled: ReadonlySet<string>
}

const WRONG_RECORD: readonly string[] = [UNRECORDED_ISSUE, 'غلط في تسجيل قديم']
const DAMAGED = 'تالف'

const diffOf = (s: Seen): number => s.counted - s.book
const ids = (moves: readonly MovementRow[]): ReadonlySet<string> => new Set(moves.map((m) => m.id))
const isLoss = (m: MovementRow): boolean =>
  m.type === MOVEMENT_TYPES.ISSUE && isImported(m, COUNT_LOSS_NOTE)

function groupBy<T>(all: readonly T[], keyOf: (one: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const one of all) {
    const known = out.get(keyOf(one))
    if (known) known.push(one)
    else out.set(keyOf(one), [one])
  }
  return out
}

/** How far around the count, and how many at once, movements that came out of order are looked for. */
const OUT_OF_ORDER_WINDOW = 12
const OUT_OF_ORDER_MOST = 3

interface Marked {
  readonly moves: readonly MovementRow[]
  readonly sum: number
}

/** Every choice of `size` of `marked`, with the sum of their marks. */
function choices(marked: readonly Marked[], size: number): Marked[] {
  if (size === 0) return [{ moves: [], sum: 0 }]
  return marked.flatMap((m, i) =>
    choices(marked.slice(i + 1), size - 1).map((c) => ({
      moves: [...m.moves, ...c.moves],
      sum: (c.sum + m.sum) >>> 0,
    })),
  )
}

/**
 * The movements a counted line knew, by the mark it keeps of them. They are usually the first ones
 * posted. A device that counted offline knew its own documents, which reached the server later, and
 * not those of the others, so a few around the count are swapped until the mark fits. When none
 * fit, the clock says, and that is not sure.
 */
function knownTo(
  line: CountedLine,
  byTime: readonly MovementRow[],
): { readonly known: ReadonlySet<string>; readonly sure: boolean } {
  const n = line.bookMoves
  const first = byTime.slice(0, n)
  if (first.length === n) {
    const missing = (line.bookSum - bookMark(first).bookSum) >>> 0
    if (missing === 0) return { known: ids(first), sure: true }
    const marked = (moves: readonly MovementRow[]): Marked[] =>
      moves.map((m) => ({ moves: [m], sum: bookMark([m]).bookSum }))
    const early = marked(first.slice(-OUT_OF_ORDER_WINDOW))
    const late = marked(byTime.slice(n, n + OUT_OF_ORDER_WINDOW))
    const most = Math.min(OUT_OF_ORDER_MOST, early.length, late.length)
    for (let size = 1; size <= most; size++) {
      const added = new Map(choices(late, size).map((c) => [c.sum, c.moves]))
      for (const out of choices(early, size)) {
        const into = added.get((missing + out.sum) >>> 0)
        if (!into) continue
        const known = first.filter((m) => !out.moves.includes(m))
        return { known: ids([...known, ...into]), sure: true }
      }
    }
  }
  return {
    known: ids(byTime.filter((m) => toMillis(m.postedAt) <= line.countedAtMs)),
    sure: false,
  }
}

/** The counts of the old workbook: all that is left of them is what they wrote off, by day. */
function workbookCounts(own: readonly MovementRow[]): Seen[] {
  const rows = own
    .filter((m) => m.source.kind === 'import')
    .sort(
      (a, b) =>
        a.businessDate.localeCompare(b.businessDate) || (a.source.row ?? 0) - (b.source.row ?? 0),
    )
  const days = groupBy(rows.filter(isLoss), (m) => m.businessDate)
  return [...days].map(([day, losses]) => {
    const settled = ids(losses)
    const known = rows.slice(0, rows.indexOf(losses.at(-1)!) + 1).filter((m) => !settled.has(m.id))
    const book = known.reduce((n, m) => n + effect(m), 0)
    return {
      count: null,
      day,
      atMs: 0,
      book,
      counted: book - losses.reduce((n, m) => n + m.qty, 0),
      priceMinor: losses[0]!.priceMinor,
      reason: null,
      known: ids(known),
      corrected: false,
      sure: true,
      blind: false,
      settled,
    }
  })
}

/**
 * Every count that had the item, oldest first. A count that did not know what one before it had
 * written off (both posted offline) is measured from what the shelf held at the one before it, and
 * what moved since that it did know: the same shortage seen twice is one.
 */
function countsOf(
  own: readonly MovementRow[],
  lines: readonly { readonly count: CountRow; readonly line: CountedLine }[],
): Seen[] {
  const byTime = [...own].sort((a, b) => toMillis(a.postedAt) - toMillis(b.postedAt))
  const effects = new Map(own.map((m) => [m.id, effect(m)]))
  const dayOf = new Map(own.map((m) => [m.id, m.businessDate]))
  const seen = lines.map(({ count, line }): Seen => {
    const counted = cairoToday(new Date(line.countedAtMs))
    const { known, sure } = knownTo(line, byTime)
    return {
      count,
      // A device whose clock runs ahead must not date it after its own document.
      day: counted > count.businessDate ? count.businessDate : counted,
      atMs: line.countedAtMs,
      book: line.bookQty,
      counted: line.countedQty,
      priceMinor: line.priceMinor,
      reason: line.reason,
      known,
      corrected: line.bookQty !== [...known].reduce((n, id) => n + (effects.get(id) ?? 0), 0),
      sure,
      blind: false,
      settled: new Set(variance(line) === 0 ? [] : [`${count.id}-${line.itemCode}`]),
    }
  })
  return [...workbookCounts(own), ...seen]
    .sort((a, b) => a.day.localeCompare(b.day) || a.atMs - b.atMs)
    .reduce<Seen[]>((kept, s) => {
      const before = kept.at(-1)
      const unknown = kept.some((k) => [...k.settled].some((id) => !s.known.has(id)))
      // One that matched may have had the correction put in its book before it was posted.
      if (!before || !unknown || diffOf(s) === 0) return [...kept, s]
      const past = new Set([...before.known, ...before.settled])
      // What is dated before that one was on the shelf, or off it, when it was counted.
      const since = [...s.known].filter(
        (id) => !past.has(id) && (dayOf.get(id) ?? '') >= before.day,
      )
      const book = since.reduce((n, id) => n + (effects.get(id) ?? 0), before.counted)
      return [...kept, { ...s, book, known: new Set([...past, ...since]), blind: true }]
    }, [])
}

function betweenOf(
  now: Seen,
  before: Seen | undefined,
  own: readonly MovementRow[],
  batches: ReadonlyMap<string, IssueRow>,
): Between {
  const since = own.filter(
    (m) => now.known.has(m.id) && !before?.known.has(m.id) && !before?.settled.has(m.id),
  )
  // Posted and cancelled inside the two counts: nothing left the shelf.
  const real = withoutCancelled(since)
  const undone = new Set(own.flatMap((m) => m.reverses ?? []))
  const issues = real.filter((m) => m.type === MOVEMENT_TYPES.ISSUE && !isLoss(m))
  const sum = (type: string): number =>
    real.filter((m) => m.type === type).reduce((n, m) => n + m.qty, 0)
  const start = before?.counted ?? 0
  const received = sum(MOVEMENT_TYPES.ADD)
  const returned = sum(MOVEMENT_TYPES.RETURN)
  const issued = issues.reduce((n, m) => n + m.qty, 0)
  return {
    since: before?.day ?? null,
    start,
    received,
    returned,
    issued,
    other: now.book - (start + received + returned - issued),
    issues: issues
      .map((m) => {
        const batch = batches.get(m.source.id ?? '')
        return {
          id: m.id,
          batchId: m.source.kind === 'issue' ? m.source.id : null,
          day: m.businessDate,
          label: m.reference?.trim() || 'صرف',
          rep: batch?.rep ?? '',
          permits: batch?.permits ?? (m.docNumber === null ? [] : [m.docNumber]),
          qty: m.qty,
          cancelled: undone.has(m.id),
        }
      })
      .sort((a, b) => a.day.localeCompare(b.day)),
  }
}

/** What takes pieces off the shelf: an issue, a loan, a return to a company. */
const goesOut = (m: MovementRow): boolean =>
  effect(m) < 0 && (m.type === MOVEMENT_TYPES.ISSUE || isLoan(m) || isSupplierReturn(m))

const total = (moves: readonly MovementRow[]): number => moves.reduce((n, m) => n + effect(m), 0)

/**
 * What came on the book between the two counts and was cancelled after this one. A cancel posted
 * before the count is in its book already when the review put it there.
 */
function undoneAfter(
  now: Seen,
  before: Seen | undefined,
  own: readonly MovementRow[],
): MovementRow[] {
  const sinceMs = now.corrected ? toMillis(now.count?.postedAt) : 0
  const undone = new Set(
    own.flatMap((m) =>
      !now.known.has(m.id) && toMillis(m.postedAt) > sinceMs ? (m.reverses ?? []) : [],
    ),
  )
  return own.filter((m) => now.known.has(m.id) && !before?.known.has(m.id) && undone.has(m.id))
}

/**
 * Pieces that went out between the two counts and that this one did not know of, less what was back
 * by then. The corrected copy of a document it did know adds only what the first one lacked.
 */
function lateOut(now: Seen, before: Seen | undefined, own: readonly MovementRow[]): number {
  const unknown = withoutCancelled(own).filter(
    (m) => !now.known.has(m.id) && m.source.kind !== 'import' && m.businessDate < now.day,
  )
  const late = unknown.filter(
    (m) => goesOut(m) && (before === undefined || m.businessDate >= before.day),
  )
  const from = new Set(late.flatMap((m) => m.source.id ?? []))
  const back = unknown.filter((m) => effect(m) > 0 && from.has(m.source.id ?? ''))
  return total(undoneAfter(now, before, own).filter(goesOut)) - total([...late, ...back])
}

/**
 * Pieces of receipts since the count before that were cancelled after this one, less every receipt
 * that came later: a corrected copy carries the day it was written, so it cannot be told by date.
 */
function neverCame(now: Seen, before: Seen | undefined, own: readonly MovementRow[]): number {
  const isReceipt = (m: MovementRow): boolean =>
    m.type === MOVEMENT_TYPES.ADD && m.source.kind === 'receipt'
  const copies = withoutCancelled(own).filter((m) => isReceipt(m) && !now.known.has(m.id))
  const undone = undoneAfter(now, before, own).filter(isReceipt)
  return total(undone) - total(copies)
}

/**
 * For each short item of a count, the one other item of its category that was over by as many. When
 * two could be it, on either side, none is named.
 */
function swapsOf(count: CountRow, categoryOf: ReadonlyMap<string, string>): Map<string, string> {
  const diffs = countedLines(count.lines).filter((l) => variance(l) !== 0)
  const same = groupBy(diffs, (l) =>
    JSON.stringify([categoryOf.get(l.itemCode) ?? l.itemCode, Math.abs(variance(l))]),
  )
  return new Map(
    [...same.values()].flatMap((lines): [string, string][] => {
      const short = lines.filter((l) => variance(l) < 0)
      const over = lines.filter((l) => variance(l) > 0)
      return short.length === 1 && over.length === 1
        ? [[short[0]!.itemCode, over[0]!.itemCode]]
        : []
    }),
  )
}

/**
 * For each shortage, the neighbouring count that found the same number over. Each serves once. A loss
 * that two offline counts wrote twice comes back as a surplus too, and says nothing of the counting.
 */
function foundAgain(seen: readonly Seen[]): Map<Seen, Seen> {
  const used = new Set<Seen>()
  const out = new Map<Seen, Seen>()
  seen.forEach((s, i) => {
    if (diffOf(s) >= 0) return
    const match = [i - 1, i + 1]
      .filter((at) => !s.blind && !seen[at]?.blind && !seen[at - 1]?.blind)
      .map((at) => seen[at])
      .find((o) => o !== undefined && !used.has(o) && diffOf(o) === -diffOf(s))
    if (!match) return
    used.add(match)
    out.set(s, match)
  })
  return out
}

function verdictOf(shortages: readonly Shortage[], explained: number): Verdict {
  if (explained === 0) return 'unexplained'
  if (explained < shortages.length) return 'partly'
  const all = (fits: (clue: Clue) => boolean): boolean => shortages.every((s) => s.clues.some(fits))
  if (all((c) => c.kind === 'damaged')) return 'damaged'
  return all((c) => c.kind !== 'damaged' && c.kind !== 'swap') ? 'recording' : 'explained'
}

/** The items short in two counts or more since `from`: most often first, then most money. */
export function repeatedShortages(input: RepeatedInput): RepeatedShortage[] {
  const { items, movements, counts, issueBatches, from } = input
  const posted = counts.filter((c) => c.status === 'posted')
  const byItem = groupBy(movements, (m) => m.itemCode)
  const linesOf = groupBy(
    posted.flatMap((count) => countedLines(count.lines).map((line) => ({ count, line }))),
    (l) => l.line.itemCode,
  )
  const categoryOf = new Map(items.map((i) => [i.code, i.category]))
  const swaps = new Map(posted.map((c) => [c.id, swapsOf(c, categoryOf)]))
  const batches = new Map(issueBatches.map((b) => [b.id, b]))

  return items
    .flatMap((item): RepeatedShortage[] => {
      const own = byItem.get(item.code) ?? []
      const all = countsOf(own, linesOf.get(item.code) ?? [])
      const inPeriod = all.filter((s) => s.day >= from)
      const short = inPeriod.filter((s) => diffOf(s) < 0)
      if (short.length < 2) return []
      const found = foundAgain(all)

      const cluesOf = (s: Seen, before: Seen | undefined): Clue[] => {
        const reason = s.reason?.trim() ?? ''
        // Somebody looked at the pieces: nothing in the journal says it better.
        if (reason === DAMAGED) return [{ kind: 'damaged' }]
        const clues: Clue[] = []
        const swap = s.count && !s.blind && swaps.get(s.count.id)?.get(item.code)
        if (swap) clues.push({ kind: 'swap', itemCode: swap })
        const other = found.get(s)
        if (other?.count) clues.push({ kind: 'found', day: other.day, countId: other.count.id })
        // What came after the count can be told only when it is sure what it knew.
        const after = s.count !== null && s.sure
        const late = after ? lateOut(s, before, own) : 0
        if (late >= -diffOf(s)) clues.push({ kind: 'late', qty: late })
        const receipt = after ? neverCame(s, before, own) : 0
        if (receipt >= -diffOf(s)) clues.push({ kind: 'receipt', qty: receipt })
        if (WRONG_RECORD.includes(reason)) clues.push({ kind: 'said', reason })
        return clues
      }

      const shortages = short.map((s): Shortage => {
        const before = all[all.indexOf(s) - 1]
        return {
          key: s.count?.id ?? `workbook-${s.day}`,
          countId: s.count?.id ?? null,
          day: s.day,
          book: s.book,
          counted: s.counted,
          short: -diffOf(s),
          reason: s.reason,
          between: betweenOf(s, before, own, batches),
          clues: cluesOf(s, before),
        }
      })
      const explained = shortages.filter((s) => s.clues.length > 0).length
      return [
        {
          item,
          counts: inPeriod.length,
          shortages,
          pieces: shortages.reduce((n, s) => n + s.short, 0),
          valueMinor: short.reduce((n, s) => n - diffOf(s) * s.priceMinor, 0),
          explained,
          verdict: verdictOf(shortages, explained),
          matchedLast: diffOf(inPeriod.at(-1)!) === 0,
        },
      ]
    })
    .sort((a, b) => b.shortages.length - a.shortages.length || b.valueMinor - a.valueMinor)
}
