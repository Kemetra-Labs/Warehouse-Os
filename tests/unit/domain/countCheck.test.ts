import { describe, expect, it } from 'vitest'
import {
  checkCount,
  settledTwice,
  type CheckedLine,
  type CountAnswer,
  type CountMovement,
} from '../../../src/domain/countCheck'
import { bookMark, variance } from '../../../src/domain/count'
import { itemBalances } from '../../../src/domain/ledger'
import type { CountLine } from '../../../src/domain/types'

const at = (ms: number) => ({ toMillis: () => ms })
const COUNTED_AT = 1000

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

const line = (over: Partial<CountLine> = {}): CountLine => ({
  itemCode: 'A',
  countedQty: 8,
  bookQty: 10,
  ...bookMark([opening]),
  priceMinor: 100,
  countedAtMs: COUNTED_AT,
  reason: null,
  ...over,
})

function check(moves: CountMovement[], over: Partial<CountLine> = {}, answer?: CountAnswer) {
  const run = (answers: ReadonlyMap<string, CountAnswer>): CheckedLine =>
    checkCount([line(over)], [opening, ...moves], answers)[0]!
  const first = run(new Map())
  return answer && first.question?.kind === 'manual'
    ? run(new Map([[first.question.key, answer]]))
    : first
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

  it('two counts that found different numbers: the item is counted again', () => {
    expect(check([move('k2-A', 'تسوية', -3, 2000, 'count')]).question).toEqual({ kind: 'unclear' })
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
    const c = check([old, cancel], { bookQty: 8, ...bookMark([opening, old]) })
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
    // Two of them that add up to nothing are still two questions.
    const two = [...moves, move('m2', 'تسوية', 2, 3000, 'manual')]
    const mixed = checkCount(
      [line()],
      [opening, ...two],
      new Map<string, CountAnswer>([
        ['m', 'book'],
        ['m2', 'stock'],
      ]),
    )[0]!
    expect(check(two).question).toMatchObject({ key: 'm' })
    expect(mixed).toMatchObject({ corrected: -2, moved: true, question: null })
    expect(after(two, mixed)).toBe(10)
    const stock = check(moves, {}, 'stock')
    expect(stock).toMatchObject({ corrected: 0, moved: true, question: null })
    expect(after(moves, stock)).toBe(6)
  })
})

describe('when devices were offline and their clocks differ', () => {
  const other = move('k2-A', 'تسوية', -2, 900, 'count')
  const own = move('r', 'إضافة', 2, 3000, 'receipt')

  it('a movement the line knew is never taken for a later one', () => {
    // Known here: the other count and an own receipt, which reaches the server after the counting.
    const known = { countedQty: 10, ...bookMark([opening, other, own]) }
    expect(check([other, own], known)).toMatchObject({ corrected: 0, moved: false, question: null })
  })

  it('finds what the line did not know, wherever the server put it', () => {
    // The own receipt was known; the other count arrived later but was posted before it.
    const c = check([other, own], { countedQty: 10, bookQty: 12, ...bookMark([opening, own]) })
    expect(c).toMatchObject({ corrected: -2, moved: false, question: null })
    const issue = move('i', 'صرف', 1, 950, 'issue')
    const both = check([other, issue, own], {
      countedQty: 10,
      bookQty: 12,
      ...bookMark([opening, own]),
    })
    expect(both).toMatchObject({ corrected: -2, moved: true, question: null })
  })

  it('asks for a new count when it cannot tell', () => {
    const many = [1, 2, 3, 4].map((n) => move(`i${n}`, 'صرف', 1, 900 + n, 'issue'))
    const c = check([...many, own], { countedQty: 10, bookQty: 12, ...bookMark([opening, own]) })
    expect(c.question).toEqual({ kind: 'unclear' })
    // More movements were known than have loaded.
    expect(check([], bookMark([opening, own])).question).toEqual({ kind: 'unclear' })
  })

  it('leaves out what was not counted', () => {
    const lines = [line(), line({ itemCode: 'B', countedQty: null })]
    expect(checkCount(lines, [opening], new Map())).toHaveLength(1)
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

  it('is quiet once a later count settled the item', () => {
    const b = count('b', 6000, { countedAtMs: 1200 })
    const c = count('c', 9000, { countedAtMs: 8000, bookQty: 6 })
    expect(settledTwice(a, [a, b, c])).toEqual([])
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

describe('a return to a company since the count', () => {
  it('is stock that moved, and is not asked about', () => {
    const sentBack = move('sr-a-L1', 'تسوية', -2, 2000, 'manual')
    const c = check([{ ...sentBack, source: { kind: 'manual', id: 'sr-a' } }])
    expect(c.question).toBeNull()
    expect(c.moved).toBe(true)
  })

  it('cancelled after the count is asked about: never taken back, or written by mistake', () => {
    const source = { kind: 'manual' as const, id: 'sr-a' }
    const cancel = { ...move('rev-sr-a-L1', 'تسوية', 2, 2000, 'manual'), source }
    const c = check([{ ...cancel, reverses: 'sr-a-L1' }])
    expect(c.question).toMatchObject({ kind: 'manual', qty: 2, returnCancel: true })
    expect(c.corrected).toBe(0)
  })
})
