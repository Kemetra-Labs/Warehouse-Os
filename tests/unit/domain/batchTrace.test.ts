import { describe, expect, it } from 'vitest'
import { knownBatches, similarBatches, traceBatch } from '../../../src/domain/batchTrace'
import { issueDoc, item, mov, type IssueFixture } from '../../helpers/exportFixtures'

const receipt = { kind: 'receipt', id: 'r1' } as const
const came = mov({
  id: 'r1-L1',
  qty: 10,
  batchNo: 'lot 7a',
  expiry: '2028-03',
  supplier: 'شركة الأمل',
  businessDate: '2026-10-10',
  source: receipt,
})
const opening = mov({
  qty: 1,
  businessDate: '2026-10-01',
  batchNo: 'OTHER',
  source: { kind: 'import', id: null },
})
const took = (id: string, batchId: string, qty: number, businessDate: string) =>
  mov({ id, type: 'صرف', qty, businessDate, source: { kind: 'issue', id: batchId } })
const batches = [
  issueDoc({ id: 'before', number: 1, businessDate: '2026-10-09' }),
  issueDoc({ id: 'same', number: 2, businessDate: '2026-10-10' }),
  issueDoc({ id: 'b1', number: 14, businessDate: '2026-10-12' }),
  issueDoc({ id: 'b2', number: 15, businessDate: '2026-10-14' }),
]
const movements = [
  opening,
  came,
  took('took1', 'before', 1, '2026-10-09'),
  took('took2', 'b1', 3, '2026-10-12'),
  took('took3', 'b2', 2, '2026-10-14'),
]
const run = (
  batchNo: string,
  all = movements,
  balance = 5,
  issueBatches: readonly IssueFixture[] = batches,
) =>
  traceBatch({
    batchNo,
    rows: [
      { item: item('SCR-01'), balance },
      { item: item('SCR-02'), balance: 9 },
    ],
    movements: all,
    issueBatches,
  })
const numbers = (all: typeof movements) => run('LOT7A', all)[0]?.issues.map((i) => i.number)

describe('traceBatch', () => {
  it('finds the batch however it is typed, and every issue since it came', () => {
    const [t, ...rest] = run(' LOT ٧A\u200f ')
    expect(rest).toEqual([])
    expect(t).toMatchObject({
      received: 10,
      atMost: 5,
      expiries: ['2028-03'],
      unnumbered: 0,
      importedIssues: 0,
      writtenOff: 0,
    })
    expect(t?.receipts).toMatchObject([
      { supplier: 'شركة الأمل', qty: 10, day: '2026-10-10', cancelled: false },
    ])
    expect(t?.issues.map((i) => [i.number, i.issued, i.beforeReceipt])).toEqual([
      [15, 2, false],
      [14, 3, false],
    ])
    expect(t?.issues[1]?.permits).toEqual(['1001', '1002'])
  })

  it('counts an issue of the day it came, and every receipt of it, the oldest first', () => {
    const again = { ...came, id: 'r2-L1', qty: 4, businessDate: '2026-10-08' }
    expect(numbers([...movements, took('took4', 'same', 1, '2026-10-10')])).toEqual([15, 14, 2])
    const [t] = run('LOT7A', [...movements, again], 50)
    expect(t?.receipts.map((r) => r.day)).toEqual(['2026-10-08', '2026-10-10'])
    expect(t).toMatchObject({ received: 14, atMost: 14 })
    expect(t?.issues.map((i) => i.number)).toEqual([15, 14, 1])
  })

  it('shows an issue below zero from before the receipt was typed in', () => {
    const early = movements.filter((m) => m !== opening)
    expect(run('LOT7A', early)[0]?.issues.at(-1)).toMatchObject({ number: 1, beforeReceipt: true })
    const doc = batches[0]!
    const issued = [{ ...doc.issued[0]!, negativeReason: 'لسه ما اتسجلش' }]
    const [t] = run('LOT7A', movements, 5, [{ ...doc, issued }, ...batches.slice(1)])
    expect(t?.issues.at(-1)).toMatchObject({ number: 1, beforeReceipt: true })
  })

  it('keeps an issue that came back, with what came back, and drops a cancelled one', () => {
    const back = mov({ type: 'مرتجع', qty: 2, source: { kind: 'manual', id: 'b2' } })
    const undo = mov({
      type: 'تسوية',
      qty: 3,
      source: { kind: 'issue', id: 'b1' },
      reverses: 'took2',
    })
    expect(run('LOT7A', [...movements, back, undo])[0]?.issues).toMatchObject([
      { number: 15, issued: 2, returned: 2 },
    ])
  })

  it('does not say none is left when the balance is wrong', () => {
    expect(run('LOT7A', movements, -2)[0]?.atMost).toBeNull()
    expect(run('LOT7A', movements, 0)[0]?.atMost).toBe(0)
  })

  it('tells of pieces it cannot place: no number, the workbook, a write-off', () => {
    const on = (businessDate: string, over: Parameters<typeof mov>[0]) =>
      mov({ businessDate, ...over })
    const old = { type: 'صرف', source: { kind: 'import', id: null } } as const
    const [t] = run('LOT7A', [
      ...movements,
      on('2026-10-02', { qty: 20 }),
      on('2026-10-11', { ...old, qty: 6 }),
      on('2026-10-05', { ...old, qty: 90 }),
      on('2026-10-13', { type: 'تسوية', qty: -5 }),
      on('2026-10-05', { type: 'تسوية', qty: -80 }),
    ])
    expect(t).toMatchObject({ unnumbered: 20, importedIssues: 6, writtenOff: 5 })
  })

  it('follows a cancelled receipt: the boxes may have been here', () => {
    const undo = mov({ type: 'تسوية', qty: -10, source: receipt, reverses: 'r1-L1' })
    const again = { ...came, id: 'r2-L1', businessDate: '2026-10-20' }
    expect(run('LOT7A', [...movements, undo])[0]).toMatchObject({
      received: 0,
      atMost: null,
      writtenOff: 0,
      receipts: [{ cancelled: true }],
    })
    const [t] = run('LOT7A', [...movements, undo, again])
    expect(t?.received).toBe(10)
    expect(t?.issues.map((i) => i.number)).toEqual([15, 14])
  })

  it('knows nothing of an unknown number or an empty one', () => {
    expect(run('LOT8')).toEqual([])
    expect(run('  ')).toEqual([])
  })
})

describe('batch numbers', () => {
  it('lists each once, and offers those that differ in punctuation only', () => {
    const known = knownBatches([came, { ...came, id: 'x', batchNo: 'LOT 7A' }, opening])
    expect(known).toEqual(['lot 7a', 'OTHER'])
    expect(similarBatches('LOT-7A', known)).toEqual(['lot 7a'])
    expect(similarBatches('LOT7A', known)).toEqual([])
    expect(similarBatches('-', known)).toEqual([])
    expect(run('LOT–7A', [{ ...came, batchNo: 'LOT-7A' }])).toHaveLength(1)
  })
})

describe('traceBatch and returns to a company', () => {
  it('takes off a return that names the batch, even one dated before its receipt', () => {
    const back = mov({
      id: 'sr-a-L1',
      type: 'تسوية',
      qty: -4,
      batchNo: 'lot 7a',
      businessDate: '2026-10-09',
      source: { kind: 'manual', id: 'sr-a' },
    })
    expect(run('LOT7A', [...movements, back], 9)[0]).toMatchObject({ sentBack: 4, atMost: 6 })
  })
})
