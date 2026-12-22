import { describe, expect, it } from 'vitest'
import { netMinorOf, netOf, repKey, repStatements } from '../../../src/domain/repStatement'
import { issueDoc, issueMovements, mov, type IssueFixture } from '../../helpers/exportFixtures'

const first = issueDoc({ rep: 'أحمد علي', businessDate: '2026-10-12' })
const second = issueDoc({ id: 'b2', number: 15, rep: ' احمد  على ', businessDate: '2026-10-05' })
const third = issueDoc({ id: 'b3', number: 16, rep: 'أحمد علي', businessDate: '2026-10-20' })
const other = issueDoc({ id: 'b4', number: 17, rep: 'منى', businessDate: '2026-10-31' })
const back = mov({
  id: 'ret-b1-L1-0-2',
  type: 'مرتجع',
  qty: 2,
  businessDate: '2026-12-01',
  source: { kind: 'manual', id: 'b1' },
})
const run = (batches: readonly IssueFixture[], extra: ReturnType<typeof mov>[] = []) =>
  repStatements({
    issueBatches: batches,
    movements: [...batches.flatMap(issueMovements), ...extra],
    from: '2026-10-01',
    to: '2026-10-31',
  })
/** Three of SCR-01 at 125.50 and four of SCR-02 at 50.00. */
const BATCH_MINOR = 3 * 12_550 + 4 * 5_000

describe('repStatements', () => {
  it('takes one name typed two ways as one person, the oldest batch first', () => {
    const reps = run([first, second, third, other])
    expect(reps.map((r) => [r.name, r.batches.map((b) => b.number)])).toEqual([
      ['أحمد علي', [15, 14, 16]],
      ['منى', [17]],
    ])
    expect(reps[0]?.spellings).toEqual(['احمد  على'])
    expect(reps[0]).toMatchObject({ issued: 21, returned: 0, issuedMinor: 3 * BATCH_MINOR })
    expect(reps[0]?.items.map((i) => [i.itemCode, i.issued])).toEqual([
      ['SCR-02', 12],
      ['SCR-01', 9],
    ])
  })

  it('counts a return against its batch, even one after the period', () => {
    const [rep] = run([first], [back])
    expect(rep?.batches[0]).toMatchObject({ issued: 7, returned: 2 })
    expect(rep && netOf(rep)).toBe(5)
    expect(rep && netMinorOf(rep)).toBe(BATCH_MINOR - 2 * 12_550)
    expect(rep?.items.find((i) => i.itemCode === 'SCR-01')).toMatchObject({ returned: 2 })
  })

  it('leaves out a reversed return, a return from no batch, drafts, cancels and other days', () => {
    const undo = mov({ type: 'تسوية', qty: -2, source: back.source, reverses: back.id })
    const loose = mov({ type: 'مرتجع', qty: 9 })
    expect(run([first], [back, undo, loose])[0]?.returned).toBe(0)
    expect(run([{ ...first, status: 'draft' }])).toEqual([])
    expect(run([{ ...first, status: 'cancelled' }])).toEqual([])
    expect(run([{ ...first, businessDate: '2026-11-01' }])).toEqual([])
    expect(run([{ ...first, businessDate: '2026-10-01' }])).toHaveLength(1)
  })

  it('does not let a return recorded twice hide other pieces', () => {
    const [rep] = run([first], [back, { ...back, id: 'ret-b1-L1-0-3', qty: 3 }])
    expect(rep?.batches[0]).toMatchObject({ issued: 7, returned: 3 })
    expect(rep?.unsettled).toEqual([{ id: 'b1', number: 14, extra: 2 }])
    expect(rep && netOf(rep)).toBe(4)
    expect(rep && netMinorOf(rep)).toBe(4 * 5_000)
  })

  it('counts returns line by line, when one item is on two lines of a batch', () => {
    const of = (line: number, qty: number) => ({
      ...back,
      itemCode: 'SCR-02',
      priceMinor: 5_000,
      id: `ret-b1-L${line}-0-${qty}`,
      qty,
    })
    const [twice] = run([first], [of(2, 2), of(2, 3)])
    const own = (r: typeof twice) => r?.items.find((i) => i.itemCode === 'SCR-02')
    expect(own(twice)).toMatchObject({ issued: 4, returned: 3 })
    expect(twice?.unsettled).toMatchObject([{ extra: 2 }])
    const [whole] = run([first], [of(2, 3), of(3, 1)])
    expect(own(whole)).toMatchObject({ issued: 4, returned: 4 })
    expect(whole?.unsettled).toEqual([])
  })

  it('tells of returns in the period from older batches, outside the figures', () => {
    const old = { ...first, id: 'old', businessDate: '2026-09-20' }
    const came = {
      ...back,
      id: 'ret-old-L1-0-2',
      businessDate: '2026-10-05',
      source: { kind: 'manual', id: 'old' },
    } as const
    expect(run([old], [came])).toMatchObject([
      { batches: [], issued: 0, returned: 0, earlier: { pieces: 2, minor: 2 * 12_550 } },
    ])
    expect(run([old, third], [came])[0]).toMatchObject({ returned: 0, earlier: { pieces: 2 } })
    expect(run([old], [{ ...came, businessDate: '2026-11-02' }])).toEqual([])
    const again = { ...came, id: 'ret-old-L1-0-3', qty: 3 }
    expect(run([old], [came, again])[0]?.unsettled).toMatchObject([{ id: 'old', extra: 2 }])
  })

  it('names a person by the usual spelling, and lists the others of the period', () => {
    const past = ['x', 'y', 'z'].map((id) => ({ ...first, id, businessDate: '2026-09-01' }))
    const [rep] = run([...past, { ...second, rep: 'احمد علي' }])
    expect(rep).toMatchObject({ name: 'أحمد علي', spellings: ['احمد علي'] })
  })

  it.each([
    ['أبو بكر', 'ابوبكر'],
    ['وائل', 'وايل'],
    ['مؤمن', 'مومن'],
    ['هانئ', 'هاني'],
    ['محمد عبد الله', 'محمد عبدالله'],
    ['د. أحمد', 'د.احمد'],
    ['مندوب ٢', 'مندوب 2\u200f'],
    ['علی', 'على'],
  ])('takes %s and %s as one', (a, b) => expect(repKey(a)).toBe(repKey(b)))

  it('keeps a batch with no name', () => {
    expect(run([{ ...first, rep: ' ' }])[0]?.name).toBe('من غير مندوب')
  })
})
