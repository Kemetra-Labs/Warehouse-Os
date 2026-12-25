import { describe, expect, it } from 'vitest'
import type { MovementRow } from '../../../src/domain/entry'
import { CountJournal, noon, twice } from '../../helpers/countJournal'

describe('which items are listed', () => {
  it('lists an item short in two counts, with the pieces and their price', () => {
    const [row, ...rest] = twice().report()
    expect(rest).toEqual([])
    expect(row).toMatchObject({ item: { code: 'A' }, counts: 2, pieces: 5, valueMinor: 500 })
    expect(row?.shortages.map((s) => [s.day, s.countId, s.book, s.counted, s.short])).toEqual([
      ['2026-03-01', 'c1', 15, 12, 3],
      ['2026-06-01', 'c2', 18, 16, 2],
    ])
  })

  it('leaves out one shortage, a surplus, and a count that was cancelled', () => {
    expect(
      new CountJournal().receive('01-10', 20).count('c1', '03-01', { A: 12 }).report(),
    ).toEqual([])
    expect(
      new CountJournal()
        .receive('01-10', 20)
        .count('c1', '03-01', { A: 12 })
        .count('c2', '04-01', { A: 14 })
        .report(),
    ).toEqual([])
    expect(twice().cancel('c2', '06-02').report()).toEqual([])
  })

  it('says how many counts the item was in, the ones that matched too', () => {
    const [row] = twice().count('c3', '07-01', { A: 16 }).report()
    expect(row).toMatchObject({ counts: 3, matchedLast: true })
    expect(row?.shortages).toHaveLength(2)
  })

  it('looks at the counts from a day on, but still knows the one before them', () => {
    const store = twice().count('c3', '07-01', { A: 15 })
    const [row] = store.report('2026-05-01')
    expect(row).toMatchObject({ counts: 2, pieces: 3 })
    expect(row?.shortages[0]?.between.since).toBe('2026-03-01')
    expect(store.report('2026-06-15')).toEqual([])
  })

  it('takes one shortage that two offline counts both wrote as one', () => {
    const store = new CountJournal().receive('01-10', 20)
    const blind = store.copy()
    store.count('c1', '03-01', { A: 17 }).count('c2', '03-02', { A: 17 }, noon('03-02', 2), blind)
    expect(store.report()).toEqual([])
  })

  it('does so with a count between them, and counts only what went missing since', () => {
    const store = new CountJournal().receive('01-10', 20)
    const blind = store.copy()
    const both = store.count('c1', '03-01', { A: 17 }).count('c2', '03-02', { A: 17 })
    const same = both.copy().count('c3', '03-03', { A: 17 }, noon('03-03', 2), blind)
    expect(same.report()).toEqual([])
    const less = both.copy().count('c3', '03-03', { A: 15 }, noon('03-03', 2), blind)
    expect(less.report()[0]).toMatchObject({ counts: 3, pieces: 5 })
    expect(less.report()[0]?.shortages[1]).toMatchObject({ book: 17, counted: 15, short: 2 })
  })

  it('measures an offline count from what the shelf held at the one before it', () => {
    // The laptop issued 4 and counted; the phone knew of neither, and found the same shelf.
    const store = new CountJournal().receive('01-10', 20)
    const phone = store.copy()
    store.issue('02-20', 4, 'i1').count('c1', '03-01', { A: 13 })
    store.count('c2', '03-02', { A: 13 }, noon('03-02', 2), phone)
    expect(store.report()).toEqual([])
  })

  it('does not add goods that were on the shelf already when the count before was made', () => {
    // The phone received 10, offline; the laptop found them on the shelf before it heard of them.
    const store = new CountJournal().receive('01-10', 20).count('c0', '02-01', { A: 19 })
    const phone = store.copy().receive('02-20', 10)
    const received = phone.entries.at(-1)!
    store
      .count('c1', '03-01', { A: 29 })
      .count('c2', '03-02', { A: 28 }, noon('03-04'), phone)
      .entries.push({ ...received, postedAt: { toMillis: () => noon('03-04') } })
    expect(store.report()[0]?.shortages[1]).toMatchObject({
      countId: 'c2',
      book: 29,
      short: 1,
      between: { received: 0, other: 0 },
    })
  })

  it('still sees what went missing between two counts of an offline device', () => {
    const store = new CountJournal().receive('01-10', 20)
    const phone = store.copy()
    store.count('c1', '03-01', { A: 17 })
    phone.count('c2', '03-02', { A: 17 }).count('c3', '03-03', { A: 16 })
    store.entries.push(...phone.entries.slice(1))
    expect(store.report()[0]?.shortages.map((x) => [x.countId, x.book, x.short])).toEqual([
      ['c1', 20, 3],
      ['c3', 17, 1],
    ])
  })

  it('does not blame the count when a loss written twice comes back as a surplus', () => {
    const store = new CountJournal().receive('01-10', 20)
    const phone = store.copy()
    store
      .count('c1', '03-01', { A: 17 })
      .count('c2', '03-02', { A: 14 }, noon('03-02', 2), phone)
      .count('c3', '04-01', { A: 14 })
    expect(store.report()[0]?.shortages.map((x) => x.clues)).toEqual([[], []])
  })

  it('never dates a count after its document, whatever the clock of the device said', () => {
    const store = twice()
    store.entries.at(-1)!.count!.lines[0]!.countedAtMs += 400 * 86_400_000
    expect(store.report()[0]?.shortages[1]?.day).toBe('2026-06-01')
  })

  it('puts the item short most often on top, then the dearest', () => {
    const store = new CountJournal()
      .receive('01-01', 20)
      .receive('01-02', 20, 'B')
      .receive('01-03', 20, 'C')
      .count('c1', '03-01', { A: 19, B: 19, C: 15 })
      .count('c2', '04-01', { A: 18, B: 18, C: 10 })
      .count('c3', '05-01', { A: 17, B: 18, C: 10 })
    expect(store.report().map((r) => r.item.code)).toEqual(['A', 'C', 'B'])
  })
})

describe('what happened between two counts', () => {
  it('lists the issues since the count before, and the figures add up to the book', () => {
    const [first, second] = twice().report()[0]!.shortages
    expect(first?.between).toMatchObject({ since: null, start: 0, issued: 5, received: 20 })
    expect(second?.between).toMatchObject({
      since: '2026-03-01',
      start: 12,
      received: 10,
      issued: 4,
      returned: 0,
      other: 0,
    })
    expect(second?.between.issues).toEqual([
      expect.objectContaining({
        batchId: 'i1',
        day: '2026-04-01',
        label: 'دفعة i1',
        rep: 'أحمد',
        permits: ['77'],
        qty: 4,
      }),
    ])
  })

  it('counts what came back and other corrections apart', () => {
    const store = new CountJournal()
      .receive('01-10', 20)
      .count('c1', '03-01', { A: 18 })
      .issue('04-01', 6, 'i1')
      .post('04-02', [{ type: 'مرتجع', qty: 2, source: { kind: 'issue', id: 'i1' } }])
      .post('04-03', [{ type: 'تسوية', qty: -1 }])
      .count('c2', '06-01', { A: 12 })
    expect(store.report()[0]?.shortages[1]).toMatchObject({
      book: 13,
      between: { start: 18, issued: 6, returned: 2, other: -1 },
    })
  })

  it('leaves out an issue cancelled before the count, and marks one cancelled after it', () => {
    const issued = new CountJournal()
      .receive('01-10', 20)
      .count('c1', '03-01', { A: 18 })
      .post('04-01', [{ id: 'x-L1', type: 'صرف', qty: 6, source: { kind: 'issue', id: 'x' } }])
    const undo = { type: 'تسوية' as const, qty: 6, reverses: 'x-L1' }
    const before = issued.copy().post('05-01', [undo]).count('c2', '06-01', { A: 17 })
    expect(before.report()[0]?.shortages[1]?.between).toMatchObject({ issued: 0, issues: [] })
    const after = issued.copy().count('c2', '06-01', { A: 10 }).post('06-05', [undo])
    expect(after.report()[0]?.shortages[1]?.between).toMatchObject({
      issued: 6,
      issues: [{ cancelled: true }],
    })
  })

  it('knows what an offline device knew, though the server had it later than others', () => {
    // The phone holds an issue and counts, offline. The laptop posts another one before it syncs.
    const store = new CountJournal().receive('01-10', 20).count('c1', '03-01', { A: 18 })
    const phone = store.copy().issue('05-10', 4, 'i1')
    const x = phone.entries.at(-1)!
    const synced = { ...x, postedAt: { toMillis: () => noon('05-13') } }
    store.issue('05-11', 1, 'y')
    store.entries.push(synced as typeof x)
    store.count('c2', '05-12', { A: 11 }, noon('05-13', 1), phone)
    expect(store.report()[0]?.shortages[1]).toMatchObject({
      book: 14,
      clues: [],
      between: { issued: 4, other: 0, issues: [{ batchId: 'i1' }] },
    })
  })

  it('goes by the clock when the count cannot tell, and then calls no issue late', () => {
    const store = twice().issue('05-20', 2, 'late', noon('06-03'))
    store.entries.find((e) => e.id === 'c2')!.count!.lines[0]!.bookSum = 1
    expect(store.report()[0]?.shortages[1]).toMatchObject({
      between: { issued: 4, received: 10 },
      clues: [],
    })
  })
})

describe('what can explain a shortage', () => {
  const cluesOf = (store: CountJournal, n = 1) => store.report()[0]?.shortages[n]?.clues

  it('has none for pieces that are simply not there', () => {
    const [row] = twice().report()
    expect(row?.shortages.map((s) => s.clues)).toEqual([[], []])
    expect(row?.verdict).toBe('unexplained')
  })

  it('names another size that was over by the same number in the same count', () => {
    const base = () => new CountJournal().receive('01-10', 20).receive('01-11', 20, 'B')
    const store = base()
      .count('c1', '03-01', { A: 17, B: 23 })
      .count('c2', '06-01', { A: 15, B: 23 })
    expect(cluesOf(store, 0)).toEqual([{ kind: 'swap', itemCode: 'B' }])
    expect(store.report()[0]).toMatchObject({ verdict: 'partly', explained: 1 })
  })

  it('does not name one when two could be it, or when it is of another category', () => {
    const two = new CountJournal()
      .receive('01-10', 20)
      .count('c1', '03-01', { A: 19, B: 1, C: 1 })
      .count('c2', '06-01', { A: 18, Z: 1 })
    expect(two.report()[0]?.shortages.map((s) => s.clues)).toEqual([[], []])
    const twoShort = new CountJournal()
      .receive('01-10', 20)
      .receive('01-11', 20, 'C')
      .count('c1', '03-01', { A: 19, B: 1, C: 19 })
      .count('c2', '06-01', { A: 18 })
    expect(twoShort.report()[0]?.shortages.map((s) => s.clues)).toEqual([[], []])
  })

  it('takes the same number found again in the next count as a wrong count, once', () => {
    const store = new CountJournal()
      .receive('01-10', 20)
      .count('c1', '03-01', { A: 17 })
      .count('c2', '04-01', { A: 20 })
      .count('c3', '05-01', { A: 17 })
    const [row] = store.report()
    expect(row?.shortages.map((s) => s.clues)).toEqual([
      [{ kind: 'found', day: '2026-04-01', countId: 'c2' }],
      [],
    ])
  })

  it('takes an issue dated before the count and written after it as the missing paper', () => {
    const store = twice().issue('05-20', 2, 'late', noon('06-03'))
    expect(cluesOf(store)).toEqual([{ kind: 'late', qty: 2 }])
    expect(cluesOf(store, 0)).toEqual([])
    // Too few to cover it, dated on the day itself, or all of it back again: no answer.
    expect(cluesOf(twice().issue('05-20', 1, 'late', noon('06-03')))).toEqual([])
    expect(cluesOf(twice().issue('06-01', 2, 'late', noon('06-03')))).toEqual([])
    const late = () => twice().issue('05-20', 2, 'late', noon('06-03'))
    const returned = (day: string) =>
      late().post(
        day,
        [{ type: 'مرتجع', qty: 2, source: { kind: 'issue', id: 'late' } }],
        noon('06-04'),
      )
    const back = returned('05-25')
    expect(cluesOf(back)).toEqual([])
    // Back only after the count: the pieces were not on the shelf when it was counted.
    expect(cluesOf(returned('06-04'))).toEqual([{ kind: 'late', qty: 2 }])
    // Dated before the count before: that one had already settled it.
    const older = twice().issue('02-20', 2, 'late', noon('06-03'))
    expect(cluesOf(older)).toEqual([])
  })

  it('does not take the corrected copy of an issue the count knew for a late one', () => {
    const store = twice()
    const i1 = store.data().movements.find((m) => m.source.id === 'i1')!
    store
      .post('06-03', [{ type: 'تسوية', qty: 4, reverses: i1.id }])
      .issue('04-01', 4, 'copy', noon('06-03', 1))
    expect(cluesOf(store)).toEqual([])
  })

  it('nor when the phone that counted had not heard of the correction', () => {
    const store = new CountJournal()
      .receive('01-10', 20)
      .count('c1', '03-01', { A: 19 })
      .issue('04-01', 4, 'i1')
    const phone = store.copy()
    const i1 = store.data().movements.find((m) => m.source.id === 'i1')!
    store
      .post('06-02', [{ type: 'تسوية', qty: 4, reverses: i1.id }])
      .issue('04-01', 4, 'copy', noon('06-02', 1))
      .count('c2', '06-01', { A: 13 }, noon('06-03'), phone)
    expect(cluesOf(store)).toEqual([])
  })

  it('takes a loan or a return to a company written late like an issue', () => {
    for (const id of ['ln-1', 'sr-1']) {
      const store = twice().post(
        '05-20',
        [{ type: 'تسوية', qty: -2, source: { kind: 'manual', id } }],
        noon('06-03'),
      )
      expect(cluesOf(store)).toEqual([{ kind: 'late', qty: 2 }])
    }
  })

  it('takes a receipt cancelled after the count as pieces that never came, unless corrected', () => {
    const cancelled = () => {
      const store = twice()
      const r = store.data().movements.find((m) => m.source.id === 'r-05-01')!
      return store.post('06-03', [{ type: 'تسوية', qty: -10, reverses: r.id }])
    }
    expect(cluesOf(cancelled())).toEqual([{ kind: 'receipt', qty: 10 }])
    // The corrected copy carries the day it was written, unless somebody changes it.
    for (const day of ['05-01', '06-03']) {
      const copy = [{ qty: 10, source: { kind: 'receipt' as const, id: 'copy' } }]
      expect(cluesOf(cancelled().post(day, copy, noon('06-03', 1)))).toEqual([])
    }
  })

  it('knows that a receipt cancelled before the count was posted is off its book already', () => {
    const store = new CountJournal()
      .receive('01-10', 20)
      .count('c1', '03-01', { A: 19 })
      .receive('05-01', 3)
    const seen = store.copy()
    const r = seen.data().movements.find((m) => m.source.id === 'r-05-01')!
    store
      .post('06-01', [{ type: 'تسوية', qty: -3, reverses: r.id }], noon('06-01', 1.5))
      .count('c2', '06-01', { A: 17 }, noon('06-01', 2), seen)
    // What the review does before posting: the cancel joins the book balance of the line.
    store.entries.at(-1)!.count!.lines[0]!.bookQty -= 3
    expect(store.report()[0]?.shortages[1]).toMatchObject({ book: 19, short: 2, clues: [] })
  })

  it('lets written damage stand over a coincidence, and calls a swap alone only possible', () => {
    const base = () => new CountJournal().receive('01-10', 20).receive('01-11', 20, 'B')
    const damaged = base()
      .count('c1', '03-01', { A: [19, 'تالف'], B: 21 })
      .count('c2', '06-01', { A: [18, 'تالف'], B: 21 })
    expect(damaged.report()[0]).toMatchObject({
      verdict: 'damaged',
      shortages: [{ clues: [{ kind: 'damaged' }] }, { clues: [{ kind: 'damaged' }] }],
    })
    const swapped = base()
      .count('c1', '03-01', { A: 19, B: 21 })
      .count('c2', '06-01', { A: 18, B: 22 })
    expect(swapped.report()[0]?.verdict).toBe('explained')
  })

  it('takes the reason written in the count, and tells damage from a wrong record', () => {
    const said = (one: string, two: string): CountJournal =>
      new CountJournal()
        .receive('01-10', 20)
        .count('c1', '03-01', { A: [17, one] })
        .count('c2', '06-01', { A: [15, two] })
    const unrecorded = said('اتصرف من غير تسجيل', 'غلط في تسجيل قديم').report()[0]
    expect(unrecorded).toMatchObject({ verdict: 'recording', explained: 2 })
    expect(unrecorded?.shortages[0]?.clues).toEqual([
      { kind: 'said', reason: 'اتصرف من غير تسجيل' },
    ])
    expect(said('تالف', 'تالف').report()[0]?.verdict).toBe('damaged')
    expect(said('تالف', 'غلط في تسجيل قديم').report()[0]?.verdict).toBe('explained')
    expect(said('فرق جرد', 'مش عارف').report()[0]).toMatchObject({
      verdict: 'unexplained',
      shortages: [{ reason: 'فرق جرد' }, { reason: 'مش عارف' }],
    })
  })
})

describe('the counts of the old workbook', () => {
  const row = (n: number, over: Partial<MovementRow>): Partial<MovementRow> => ({
    source: { kind: 'import', id: null, row: n },
    ...over,
  })

  it('takes what a count wrote off there as a shortage of its day', () => {
    const store = new CountJournal()
      .post(
        '02-01',
        [
          row(1, { businessDate: '2026-01-01', qty: 30, note: 'رصيد افتتاحي' }),
          row(3, { businessDate: '2026-01-20', type: 'صرف', qty: 2, note: 'تسوية عجز الجرد' }),
          row(4, { businessDate: '2026-01-20', type: 'صرف', qty: 1, note: 'تسوية عجز الجرد' }),
          row(5, { businessDate: '2026-01-25', type: 'صرف', qty: 4 }),
          row(2, { businessDate: '2026-01-10', type: 'صرف', qty: 5 }),
        ],
        noon('02-01'),
      )
      .count('c1', '03-01', { A: 16 })
    const [found] = store.report()
    expect(found).toMatchObject({ counts: 2, pieces: 5 })
    expect(found?.shortages[0]).toMatchObject({
      day: '2026-01-20',
      countId: null,
      book: 25,
      counted: 22,
      short: 3,
      between: { since: null, issued: 5 },
    })
    expect(found?.shortages[1]).toMatchObject({
      book: 18,
      short: 2,
      between: { since: '2026-01-20', start: 22, issued: 4, other: 0 },
    })
  })
})
