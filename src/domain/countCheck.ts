/**
 * What the ledger wrote on an item after it was counted, and what that means for its difference.
 *
 * - Stock that really moved (صرف, إضافة, مرتجع) changes the shelf and the book together: the
 *   difference stays, and the review says so in case the movement came before the counting.
 * - A correction of the book (the تسوية of another count, a cancel of an older document) changes
 *   only the book: it joins the line's book balance, or the same shortage is written off twice.
 * - A تسوية made by hand can be either, so the review asks.
 */
import { bookMark, countedLines, type CountedLine } from './count'
import { toMillis } from './dates'
import { effect } from './ledger'
import { isLoan } from './loan'
import { isSupplierReturn } from './supplierReturn'
import { MOVEMENT_TYPES, type CountLine, type Movement } from './types'

export type CountMovement = Pick<
  Movement,
  'type' | 'qty' | 'itemCode' | 'reverses' | 'postedAt'
> & {
  readonly id: string
  readonly source: Pick<Movement['source'], 'kind'> & { readonly id?: string | null }
}

export type CountQuestion =
  /** A تسوية by hand came after the counting: `qty` is what it did to the balance. */
  | {
      readonly kind: 'manual'
      readonly key: string
      readonly qty: number
      /** It is the cancel of a return to a company, and is asked about in those words. */
      readonly returnCancel: boolean
      /** The permit cancelled is a loan's, not a company's return. */
      readonly loan?: true
    }
  /** What the difference is now cannot be told: the item is counted again. */
  | { readonly kind: 'unclear' }

/** `book`: the ledger was put right. `stock`: the goods themselves changed after the counting. */
export type CountAnswer = 'book' | 'stock'

export interface CheckedLine {
  /** The line as it should be posted: corrections made since are in its book balance. */
  readonly line: CountedLine
  /** What those corrections added to the book balance. */
  readonly corrected: number
  /** Goods moved after the item was counted. */
  readonly moved: boolean
  /** What must be answered before the count is posted. */
  readonly question: CountQuestion | null
}

const total = (moves: readonly CountMovement[]): number => moves.reduce((n, m) => n + effect(m), 0)

/** How far back, and how many at once, late movements are looked for one by one. */
const LATE_WINDOW = 12
const LATE_MOST = 3

/** Some `size` of `moves` that fit, or null. */
function pick(
  moves: readonly CountMovement[],
  size: number,
  fits: (picked: readonly CountMovement[]) => boolean,
  picked: readonly CountMovement[] = [],
): readonly CountMovement[] | null {
  if (size === 0) return fits(picked) ? picked : null
  for (let i = 0; i + size <= moves.length; i++) {
    const found = pick(moves.slice(i + 1), size - 1, fits, [...picked, moves[i]!])
    if (found) return found
  }
  return null
}

/**
 * The movements that the line's book balance did not have; null when that cannot be told. They are
 * usually the last ones. When a device posted offline, the server may have put its movements after
 * them, so the other recent ones are tried too.
 */
function movesSince(
  line: CountedLine,
  moves: readonly CountMovement[],
): readonly CountMovement[] | null {
  const sorted = [...moves].sort((a, b) => toMillis(a.postedAt) - toMillis(b.postedAt))
  const size = sorted.length - line.bookMoves
  if (size < 0) return null // some have not loaded
  const fits = (since: readonly CountMovement[]): boolean => {
    const known = sorted.filter((m) => !since.includes(m))
    return bookMark(known).bookSum === line.bookSum
  }
  const last = sorted.slice(line.bookMoves)
  if (fits(last)) return last
  return size > LATE_MOST ? null : pick(sorted.slice(-LATE_WINDOW), size, fits)
}

function checkLine(
  line: CountedLine,
  moves: readonly CountMovement[],
  answers: ReadonlyMap<string, CountAnswer>,
): CheckedLine {
  const since = movesSince(line, moves)
  if (since === null) return { line, corrected: 0, moved: true, question: { kind: 'unclear' } }
  const ids = new Set(since.map((m) => m.id))
  const undone = new Set(since.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  // Posted and cancelled since: nothing happened, to the shelf or to the book.
  const real = since.filter(
    (m) => !undone.has(m.id) && (m.reverses === null || !ids.has(m.reverses)),
  )
  // A return to a company, and a loan, move goods on the shelf though written as a تسوية. A cancel
  // of one may be either (the goods never moved, or came back), so it is asked about.
  const onPermit = (m: CountMovement): boolean => isSupplierReturn(m) || isLoan(m)
  const returnCancel = (m: CountMovement): boolean => m.reverses !== null && onPermit(m)
  const isBook = (m: CountMovement): boolean =>
    (m.reverses !== null && !returnCancel(m)) ||
    (m.type === MOVEMENT_TYPES.ADJUST && m.source.kind === 'count')
  const isSettlement = (m: CountMovement): boolean =>
    m.type === MOVEMENT_TYPES.ADJUST && (!onPermit(m) || returnCancel(m))
  const byHand = real.filter((m) => !isBook(m) && isSettlement(m))
  const goods = real.some((m) => !isBook(m) && !isSettlement(m))
  // Each has its own answer: one may put the book right and the next be goods that were damaged.
  const answered = (a: CountAnswer | undefined) => byHand.filter((m) => answers.get(m.id) === a)
  const corrected = total([...real.filter(isBook), ...answered('book')])
  const [open] = answered(undefined)
  // Another count settled the item after this one saw it, and found something else: which of the
  // two is right only the shelf can tell.
  const recounted = real.some((m) => m.reverses === null && m.source.kind === 'count')
  if (recounted && line.countedQty !== line.bookQty + corrected) {
    return { line, corrected: 0, moved: true, question: { kind: 'unclear' } }
  }
  return {
    line: { ...line, bookQty: line.bookQty + corrected },
    corrected,
    moved: goods || answered('stock').length > 0,
    question: open
      ? {
          kind: 'manual',
          key: open.id,
          qty: effect(open),
          returnCancel: returnCancel(open),
          ...(returnCancel(open) && isLoan(open) ? { loan: true as const } : {}),
        }
      : null,
  }
}

/** Every counted line held against what the ledger wrote since. */
export function checkCount(
  lines: readonly CountLine[],
  movements: readonly CountMovement[],
  answers: ReadonlyMap<string, CountAnswer>,
): CheckedLine[] {
  const counted = countedLines(lines)
  const byItem = new Map<string, CountMovement[]>(counted.map((l) => [l.itemCode, []]))
  for (const m of movements) byItem.get(m.itemCode)?.push(m)
  return counted.map((l) => checkLine(l, byItem.get(l.itemCode) ?? [], answers))
}

export interface PostedCount {
  readonly id: string
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly postedAt: object | null
  readonly lines: readonly CountLine[]
}

/**
 * The items that this count and another one both settled from the same balance, neither knowing of
 * the other (both posted offline): their difference was written twice.
 */
export function settledTwice(count: PostedCount, all: readonly PostedCount[]): string[] {
  if (count.status !== 'posted') return []
  const others = all.filter((c) => c.id !== count.id && c.status === 'posted')
  /** Counted again after both: whatever was wrong is settled. */
  const settled = (code: string, sinceMs: number): boolean =>
    others.some((c) =>
      countedLines(c.lines).some((l) => l.itemCode === code && l.countedAtMs > sinceMs),
    )
  const postedMs = toMillis(count.postedAt)
  const twice = (l: CountedLine): boolean =>
    l.countedQty !== l.bookQty &&
    others.some((other) =>
      countedLines(other.lines).some(
        (o) =>
          o.itemCode === l.itemCode &&
          o.bookQty === l.bookQty &&
          o.countedQty !== o.bookQty &&
          l.countedAtMs <= toMillis(other.postedAt) &&
          o.countedAtMs <= postedMs &&
          !settled(l.itemCode, Math.max(postedMs, toMillis(other.postedAt))),
      ),
    )
  return countedLines(count.lines)
    .filter(twice)
    .map((l) => l.itemCode)
}
