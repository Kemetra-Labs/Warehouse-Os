import { describe, expect, it } from 'vitest'
import {
  countBody,
  countDay,
  countedLines,
  countMovements,
  countSummary,
  mergeCounts,
  movedSince,
  newCountDraft,
  newLines,
  setCount,
  setCountReason,
  type CountDraft,
} from '../../../src/domain/count'
import { planCancel } from '../../../src/domain/cancel'
import { postedDocuments } from '../../../src/domain/documents'
import {
  cancelEntry,
  countEntry,
  project,
  type StoredDraft,
  type StoredEntry,
} from '../../../src/domain/entry'
import { describeDocument } from '../../../src/domain/itemHistory'
import { itemBalances } from '../../../src/domain/ledger'
import { buildMovementViews } from '../../../src/domain/movementsView'
import { draftSchema, entrySchema, type NewEntry } from '../../../src/domain/types'

const CTX = { uid: 'owner', deviceId: 'dev' }
const DAY = Date.UTC(2026, 11, 20, 9)
const at = (ms: number) => ({ toMillis: () => ms })
const now = (bookQty: number, nowMs = DAY, priceMinor = 100) => ({ bookQty, nowMs, priceMinor })

const start = newCountDraft('', '2026-12-20')
/** A: 8 of 10. B: 5 of 5. C: 3 where the book said minus one. */
const counted = [
  ['A', 8, 10],
  ['B', 5, 5],
  ['C', 3, -1],
].reduce<CountDraft>(
  (d, [code, qty, book]) => setCount(d, String(code), Number(qty), now(Number(book))),
  start,
)

const stored = (id: string, entry: NewEntry, ms = DAY): StoredEntry => ({
  ...entrySchema.parse({ ...entry, postedAt: at(ms) }),
  id,
})

describe('counting', () => {
  it('keeps the balance of the moment beside what was counted', () => {
    expect(counted.lines[0]).toMatchObject({ itemCode: 'A', countedQty: 8, bookQty: 10 })
    const again = setCount(counted, 'A', 9, now(9))
    expect(again.lines).toHaveLength(3)
    expect(again.lines[0]).toMatchObject({ countedQty: 9, bookQty: 9 })
  })

  it('an item counted as zero is a count; one that was cleared is not', () => {
    const zero = setCount(start, 'A', 0, now(2))
    expect(countedLines(zero.lines)).toHaveLength(1)
    expect(countedLines(setCount(zero, 'A', null, now(2)).lines)).toEqual([])
    expect(setCount(start, 'A', null, now(2))).toBe(start)
  })

  it('sums what was found, missing and matched', () => {
    expect(countSummary(counted.lines)).toEqual({
      counted: 3,
      matched: 1,
      differences: 2,
      surplus: 4,
      shortage: 2,
      valueMinor: 200,
    })
  })

  it('names the items that moved after they were counted', () => {
    const balances: Record<string, number> = { A: 10, B: 4, C: -1 }
    expect([...movedSince(counted.lines, (c) => balances[c] ?? 0)]).toEqual(['B'])
  })

  it('is dated the day the last item was counted', () => {
    expect(countDay(start)).toBe('2026-12-20')
    expect(countDay(setCount(counted, 'D', 1, now(1, DAY + 86_400_000)))).toBe('2026-12-21')
  })
})

describe('one count on two devices', () => {
  const phone = setCount(start, 'A', 1, now(1, DAY))
  const laptop = setCount(start, 'B', 2, now(2, DAY + 5))

  it('keeps the shelves of both, and the later count of one item', () => {
    const both = mergeCounts(phone, laptop)
    expect(both.lines.map((l) => l.itemCode)).toEqual(['A', 'B'])
    const later = setCount(phone, 'A', 7, now(1, DAY + 9))
    expect(mergeCounts(later, phone).lines[0]?.countedQty).toBe(7)
    expect(mergeCounts(phone, later).lines[0]?.countedQty).toBe(7)
  })

  it('a cleared item stays cleared when an older copy arrives', () => {
    const cleared = setCount(phone, 'A', null, now(1, DAY + 1))
    expect(countedLines(mergeCounts(cleared, phone).lines)).toEqual([])
  })

  it('writes only when it holds something the store does not', () => {
    const both = mergeCounts(phone, laptop)
    expect(newLines(null, phone)).toEqual(phone.lines)
    expect(newLines(phone, both).map((l) => l.itemCode)).toEqual(['B'])
    expect(newLines(both, phone)).toEqual([])
  })

  it('two counts with one timestamp settle on the same line everywhere', () => {
    const other = setCount(start, 'A', 6, now(1, DAY))
    expect(mergeCounts(phone, other).lines).toEqual(mergeCounts(other, phone).lines)
    expect(newLines(phone, other).length + newLines(other, phone).length).toBe(1)
  })

  it('a change made with a slow clock still wins over what it replaces', () => {
    const slow = setCount(phone, 'A', 4, now(1, DAY - 1000))
    expect(mergeCounts(phone, slow).lines[0]?.countedQty).toBe(4)
    expect(newLines(phone, setCountReason(phone, 'A', 'تالف'))).toHaveLength(1)
  })
})

describe('posting a count', () => {
  const entry = countEntry('k1', setCountReason(counted, 'A', 'تالف'), CTX)

  it('writes one signed settlement per difference, and nothing for a match', () => {
    expect(entry.movements.map((m) => [m.id, m.type, m.qty, m.reason])).toEqual([
      ['k1-A', 'تسوية', -2, 'تالف'],
      ['k1-C', 'تسوية', 4, 'فرق جرد'],
    ])
    expect(entry.movements[0]).toMatchObject({
      source: { kind: 'count', id: 'k1' },
      businessDate: '2026-12-20',
    })
  })

  it('keeps the matched items in the minutes, and drops the cleared ones', () => {
    const cleared = setCount(counted, 'C', null, now(-1, DAY + 1))
    expect(countBody(cleared).lines.map((l) => [l.itemCode, l.reason])).toEqual([
      ['A', 'فرق جرد'],
      ['B', null],
    ])
    expect(countMovements(countBody(cleared), { id: 'k', ...CTX })).toHaveLength(1)
  })

  it('does not undo what moved after the item was counted', () => {
    // The book said 10, the hand 8; then 3 went out. The shelf holds 5, and so must the book.
    const moved = [{ type: 'تسوية' as const, itemCode: 'A', qty: 7, batchNo: null, expiry: null }]
    expect(itemBalances([...moved, ...entry.movements]).get('A')).toBe(5)
  })

  it('other kinds carry no count key, so rules that predate counts still take them', () => {
    expect(entry).toHaveProperty('count')
    expect(entry.receipt).toBeNull()
  })
})

describe('a count on the screens', () => {
  const posted = stored('k1', countEntry('k1', counted, CTX))
  const draft: StoredDraft = {
    ...draftSchema.parse({
      ...counted,
      kind: 'count',
      status: 'draft',
      lines: { dev: Object.fromEntries(counted.lines.map((l) => [l.itemCode, l])) },
    }),
    id: 'k2',
  }

  it('shows open counts and posted ones, and hides the draft of a posted one', () => {
    const p = project({ items: [], entries: [posted], drafts: [draft, { ...draft, id: 'k1' }] })
    expect(p.counts.map((c) => [c.id, c.status])).toEqual([
      ['k1', 'posted'],
      ['k2', 'draft'],
    ])
    expect(postedDocuments([], [], p.counts)).toMatchObject([
      { title: 'جرد', party: 'المخزن كله', items: 3, link: '/count/k1' },
    ])
  })

  it('reads the latest line of an item, whichever device wrote it', () => {
    const line = (countedQty: number | null, countedAtMs: number) => ({
      A: { ...counted.lines[0]!, countedQty, countedAtMs },
    })
    const read = (lines: Extract<StoredDraft, { kind: 'count' }>['lines']) =>
      project({ items: [], entries: [], drafts: [{ ...draft, lines } as StoredDraft] }).counts[0]
    // Counted on the laptop offline, then cleared on the phone: the late write does not win.
    expect(read({ phone: line(null, 2), laptop: line(7, 1) })?.lines[0]?.countedQty).toBeNull()
    expect(read({ laptop: line(7, 1), phone: line(null, 2) })?.lines[0]?.countedQty).toBeNull()
    expect(read({ phone: line(3, 1), laptop: line(7, 2) })?.lines).toHaveLength(1)
  })

  it('names the count on its movements, and cancelling it puts the balances back', () => {
    const before = project({ items: [], entries: [posted], drafts: [] })
    const outcome = planCancel({
      kind: 'count',
      docId: 'k1',
      status: 'posted',
      reason: 'اتجرد مرتين',
      today: '2026-12-22',
      ...CTX,
      movements: before.movements,
      expectedMovements: 2,
    })
    if (!outcome.ok) throw new Error(outcome.problem.code)
    const cancel = cancelEntry('k1', outcome.plan, '2026-12-22', CTX)
    const after = project({
      items: [],
      entries: [posted, stored(cancel.id, cancel.entry, DAY + 1)],
      drafts: [],
    })
    expect(after.counts[0]).toMatchObject({ status: 'cancelled', cancelReason: 'اتجرد مرتين' })
    expect([...itemBalances(after.movements).values()]).toEqual([0, 0])
    const views = buildMovementViews(after.movements, {
      items: [],
      receipts: [],
      issueBatches: [],
      counts: after.counts,
      millisOf: () => 1,
    })
    expect(views[0]).toMatchObject({ source: 'count', link: '/count/k1', docCancelled: true })
    expect(describeDocument(before.movements[0]!)).toEqual({
      label: 'جرد · فرق جرد',
      link: '/count/k1',
    })
  })
})
