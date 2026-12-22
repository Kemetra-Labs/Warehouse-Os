import { describe, expect, it } from 'vitest'
import { shortages } from '../../../src/domain/shortages'
import { issueDoc, issueMovements, item, type IssueFixture } from '../../helpers/exportFixtures'

/** One piece of SCR-02 (50.00) went out in place of SCR-01 (125.50). */
const batch = (over: Partial<IssueFixture> = {}): IssueFixture => issueDoc(over)
const movementsOf = (b: IssueFixture) =>
  issueMovements(b).map((m, i) => {
    const line = b.issued[i]!
    return line.forItemCode === null
      ? m
      : { ...m, substituteFor: { itemCode: line.forItemCode, qty: line.qty } }
  })
const run = (batches: IssueFixture[], over = {}) =>
  shortages({
    rows: [
      { item: item('SCR-01'), balance: 0 },
      { item: item('SCR-02'), balance: 7 },
    ],
    movements: batches.flatMap(movementsOf),
    issueBatches: batches,
    from: '2026-10-01',
    to: '2026-10-31',
    ...over,
  })

describe('shortages', () => {
  it('counts a substitute for the item that was missing, with the price difference of the day', () => {
    const rows = run([batch(), batch({ id: 'b2', number: 15 })])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      item: { code: 'SCR-01' },
      batches: 2,
      substituted: 2,
      substitutes: [{ itemCode: 'SCR-02', qty: 2 }],
      belowZero: 0,
      differenceMinor: 2 * (5_000 - 12_550),
      balance: 0,
    })
  })

  it('counts an issue below zero, with its reasons, once per batch', () => {
    const doc = batch()
    const issued = [
      { ...doc.issued[0]!, negativeReason: 'حالة مستعجلة' },
      doc.issued[1]!,
      doc.issued[2]!,
    ]
    const [row] = run([{ ...doc, issued }])
    expect(row).toMatchObject({ batches: 1, belowZero: 1, reasons: ['حالة مستعجلة'] })
  })

  it('puts the item most often missing first, a batch with only a reason counted too', () => {
    const doc = batch({ id: 'b2', number: 15 })
    const issued = [{ ...doc.issued[1]!, negativeReason: 'عجز' }]
    const third = { ...doc, id: 'b3', issued }
    const rows = run([batch(), { ...doc, issued }, third])
    expect(rows.map((r) => [r.item.code, r.batches])).toEqual([
      ['SCR-02', 2],
      ['SCR-01', 1],
    ])
  })

  it('leaves out drafts, cancelled batches and other days', () => {
    expect(run([batch({ status: 'cancelled' })])).toEqual([])
    expect(run([batch({ status: 'draft' })])).toEqual([])
    expect(run([batch()], { from: '2026-10-13' })).toEqual([])
    expect(run([batch()], { from: '2026-10-12', to: '2026-10-12' })).toHaveLength(1)
  })
})
