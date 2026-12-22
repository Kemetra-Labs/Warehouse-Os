import { describe, expect, it } from 'vitest'
import {
  checkCount,
  settledTwice,
  type CheckedLine,
  type CountAnswer,
  type CountMovement,
} from '../../../src/domain/countCheck'
import { variance } from '../../../src/domain/count'
import { itemBalances } from '../../../src/domain/ledger'
import type { CountLine } from '../../../src/domain/types'

const at = (ms: number) => ({ toMillis: () => ms })
const COUNTED_AT = 1000

const line = (over: Partial<CountLine> = {}): CountLine => ({
  itemCode: 'A',
  countedQty: 8,
  bookQty: 10,
  priceMinor: 100,
  countedAtMs: COUNTED_AT,
  reason: null,
  ...over,
})

type Kind = CountMovement['source']['kind']
const move = (
  id: string,
  type: CountMovement['type'],
  qty: number,
  ms: number,
  kind: Kind,
  reverses: string | null = null,
): CountMovement => ({
  id,
  type,
  qty,
  itemCode: 'A',
  reverses,
  postedAt: at(ms),
  source: { kind },
})
const opening = move('open', 'إضافة', 10, 1, 'import')

function check(moves: CountMovement[], over: Partial<CountLine> = {}, answer?: CountAnswer) {
  const run = (answers: ReadonlyMap<string, CountAnswer>): CheckedLine =>
    checkCount([line(over)], [opening, ...moves], answers)[0]!
  const first = run(new Map())
  return answer && first.question ? run(new Map([[first.question.key, answer]])) : first
}

/** The balance once the count is posted. */
const after = (moves: CountMovement[], c: CheckedLine): number =>
  (itemBalances([opening, ...moves].map((m) => ({ ...m, batchNo: null, expiry: null }))).get('A') ??
    0) + variance(c.line)

describe('what the ledger wrote after an item was counted', () => {
  it('nothing: the line stands as it is', () => {
    const c = check([])
    expect(c).toMatchObject({ corrected: 0, moved: false, question: null })
    expect(variance(c.line)).toBe(-2)
  })

  it('goods that were issued keep the difference, and are pointed out', () => {
    const moves = [move('i', 'صرف', 3, 2000, 'issue')]
    const c = check(moves)
    expect(c).toMatchObject({ corrected: 0, moved: true, question: null })
    expect(after(moves, c)).toBe(5)
  })

  it('points out movements that add up to nothing too', () => {
    const c = check([move('i', 'صرف', 3, 2000, 'issue'), move('r', 'إضافة', 3, 3000, 'receipt')])
    expect(c.moved).toBe(true)
  })

  it('the same shortage settled by another count is not written off twice', () => {
    const moves = [move('k2-A', 'تسوية', -2, 2000, 'count')]
    const c = check(moves)
    expect(c).toMatchObject({ corrected: -2, moved: false, question: null })
    expect(variance(c.line)).toBe(0)
    expect(after(moves, c)).toBe(8)
  })

  it('a count that was posted and cancelled since changes nothing', () => {
    const moves = [
      move('k2-A', 'تسوية', -2, 2000, 'count'),
      move('rev-k2-A', 'تسوية', 2, 3000, 'count', 'k2-A'),
    ]
    expect(check(moves)).toMatchObject({ corrected: 0, moved: false, question: null })
    expect(after(moves, check(moves))).toBe(8)
  })

  it('the cancel of an older issue puts the book right', () => {
    const old = move('i', 'صرف', 2, 500, 'issue')
    const cancel = move('rev-i', 'تسوية', 2, 2000, 'issue', 'i')
    const c = check([old, cancel], { bookQty: 8 })
    expect(c).toMatchObject({ corrected: 2, moved: false })
    expect(after([old, cancel], c)).toBe(8)
  })

  it('an issue made and cancelled after the counting never happened', () => {
    const moves = [
      move('i', 'صرف', 3, 2000, 'issue'),
      move('rev-i', 'تسوية', 3, 3000, 'issue', 'i'),
    ]
    const c = check(moves)
    expect(c).toMatchObject({ corrected: 0, moved: false })
    expect(after(moves, c)).toBe(8)
  })

  it('a settlement by hand can be either, so it is asked about', () => {
    const moves = [move('m', 'تسوية', -2, 2000, 'manual')]
    expect(check(moves).question).toMatchObject({ kind: 'manual', qty: -2 })
    const book = check(moves, {}, 'book')
    expect(book).toMatchObject({ corrected: -2, moved: false, question: null })
    expect(after(moves, book)).toBe(8)
    const stock = check(moves, {}, 'stock')
    expect(stock).toMatchObject({ corrected: 0, moved: true, question: null })
    expect(after(moves, stock)).toBe(6)
  })
})

describe('when the clocks do not agree', () => {
  it('finds the moment by the balance that the line kept', () => {
    // The device is slow: the issue looks later than the counting, but was already in the book.
    const known = check([move('i', 'صرف', 2, 2000, 'issue')], { bookQty: 8 })
    expect(known).toMatchObject({ moved: false, question: null })
    // The device is fast: the issue looks earlier, but the book did not have it.
    const unknown = check([move('i', 'صرف', 2, 900, 'issue')])
    expect(unknown.moved).toBe(true)
  })

  it('asks when no moment has that balance, and takes the answer', () => {
    const moves = [move('i', 'صرف', 4, 900, 'issue')]
    expect(check(moves, { bookQty: 7 }).question?.kind).toBe('unclear')
    expect(check(moves, { bookQty: 7 }, 'stock')).toMatchObject({ moved: true, question: null })
  })

  it('does not split the movements of one entry', () => {
    const batches = [move('r1', 'إضافة', 2, 900, 'receipt'), move('r2', 'إضافة', 3, 900, 'receipt')]
    expect(check(batches, { bookQty: 12 }).question?.kind).toBe('unclear')
    expect(check(batches, { bookQty: 15 }).question).toBeNull()
  })

  it('an item with no movement at all is counted from zero', () => {
    const [c] = checkCount(
      [line({ bookQty: 0 }), line({ itemCode: 'B', countedQty: null })],
      [],
      new Map(),
    )
    expect(c).toMatchObject({ moved: false, question: null })
  })
})

describe('settledTwice', () => {
  const count = (id: string, postedMs: number, over: Partial<CountLine> = {}) => ({
    id,
    status: 'posted' as const,
    postedAt: at(postedMs),
    lines: [line(over)],
  })
  const a = count('a', 5000)

  it('names the items two counts wrote off without seeing each other', () => {
    const b = count('b', 6000, { countedAtMs: 1200 })
    expect(settledTwice(a, [a, b])).toEqual(['A'])
    expect(settledTwice(b, [a, b])).toEqual(['A'])
  })

  it('is quiet about a later count, a corrected line, a match and a cancelled count', () => {
    const others = [
      count('later', 9000, { countedAtMs: 7000 }),
      count('corrected', 6000, { bookQty: 8, countedQty: 7 }),
      count('match', 6000, { countedQty: 10 }),
      { ...count('cancelled', 6000), status: 'cancelled' as const },
    ]
    expect(settledTwice(a, [a, ...others])).toEqual([])
    expect(settledTwice({ ...a, status: 'cancelled' }, [count('b', 6000)])).toEqual([])
  })
})
