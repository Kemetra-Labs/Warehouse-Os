/**
 * What the ledger wrote on an item after it was counted, and what that means for its difference.
 *
 * - Stock that really moved (صرف, إضافة, مرتجع) changes the shelf and the book together: the
 *   difference stays, and the review says so in case the movement came before the counting.
 * - A correction of the book (the تسوية of another count, a cancel of an older document) changes
 *   only the book: it joins the line's book balance, or the same shortage is written off twice.
 * - A تسوية made by hand can be either, so the review asks.
 */
import { countedLines, type CountedLine } from './count'
import { toMillis } from './dates'
import { effect } from './ledger'
import { MOVEMENT_TYPES, type CountLine, type Movement } from './types'

export type CountMovement = Pick<
  Movement,
  'type' | 'qty' | 'itemCode' | 'reverses' | 'postedAt'
> & {
  readonly id: string
  readonly source: Pick<Movement['source'], 'kind'>
}

export type CountQuestion =
  /** A تسوية by hand came after the counting: `qty` is what it did to the balance. */
  | { readonly kind: 'manual'; readonly key: string; readonly qty: number }
  /** The balance changed, and the ledger does not tell whether before the counting or after. */
  | { readonly kind: 'unclear'; readonly key: string }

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

/**
 * The movements that came after the line was counted; null when the ledger cannot tell. The clocks
 * of the devices and the server differ, so the time alone is not trusted: the point looked for is
 * the nearest one at which the ledger really stood at the balance that the line kept.
 */
function movesSince(line: CountedLine, moves: readonly CountMovement[]): CountMovement[] | null {
  const sorted = [...moves].sort((a, b) => toMillis(a.postedAt) - toMillis(b.postedAt))
  const byTime = sorted.filter((m) => toMillis(m.postedAt) <= line.countedAtMs).length
  let best: number | null = null
  let balance = 0
  for (let cut = 0; cut <= sorted.length; cut++) {
    const last = sorted[cut - 1]
    const next = sorted[cut]
    if (last) balance += effect(last)
    // Movements of one entry are posted together: the count cannot fall between them.
    if (last && next && toMillis(last.postedAt) === toMillis(next.postedAt)) continue
    if (balance !== line.bookQty) continue
    if (best === null || Math.abs(cut - byTime) < Math.abs(best - byTime)) best = cut
  }
  return best === null ? null : sorted.slice(best)
}

function checkLine(
  line: CountedLine,
  moves: readonly CountMovement[],
  answers: ReadonlyMap<string, CountAnswer>,
): CheckedLine {
  const since = movesSince(line, moves)
  if (since === null) {
    const key = `${line.itemCode}:${line.countedAtMs}:${total(moves)}`
    const question = answers.has(key) ? null : ({ kind: 'unclear', key } as const)
    return { line, corrected: 0, moved: true, question }
  }
  const ids = new Set(since.map((m) => m.id))
  const undone = new Set(since.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  // Posted and cancelled since: nothing happened, to the shelf or to the book.
  const real = since.filter(
    (m) => !undone.has(m.id) && (m.reverses === null || !ids.has(m.reverses)),
  )
  const isBook = (m: CountMovement): boolean =>
    m.reverses !== null || (m.type === MOVEMENT_TYPES.ADJUST && m.source.kind === 'count')
  const byHand = real.filter((m) => !isBook(m) && m.type === MOVEMENT_TYPES.ADJUST)
  const goods = real.some((m) => !isBook(m) && m.type !== MOVEMENT_TYPES.ADJUST)
  const qty = total(byHand)
  const key = byHand.map((m) => m.id).join()
  const answer = answers.get(key)
  const corrected = total(real.filter(isBook)) + (answer === 'book' ? qty : 0)
  return {
    line: { ...line, bookQty: line.bookQty + corrected },
    corrected,
    moved: goods || (qty !== 0 && answer === 'stock'),
    question: qty !== 0 && answer === undefined ? { kind: 'manual', key, qty } : null,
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
  const twice = (l: CountedLine): boolean =>
    l.countedQty !== l.bookQty &&
    others.some((other) =>
      countedLines(other.lines).some(
        (o) =>
          o.itemCode === l.itemCode &&
          o.bookQty === l.bookQty &&
          o.countedQty !== o.bookQty &&
          l.countedAtMs <= toMillis(other.postedAt) &&
          o.countedAtMs <= toMillis(count.postedAt),
      ),
    )
  return countedLines(count.lines)
    .filter(twice)
    .map((l) => l.itemCode)
}
