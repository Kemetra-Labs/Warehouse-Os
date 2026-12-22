import { describe, expect, it } from 'vitest'
import { correctedIssue, correctedReceipt } from '../../../src/domain/correctedCopy'
import { newIssueDraft } from '../../../src/domain/issue'
import {
  addRequested,
  addSubstitute,
  issueNegative,
  removeRequested,
  restoreRequested,
} from '../../../src/domain/issueEdit'
import type { StockView } from '../../../src/domain/issueStock'
import { newDraft, newLine } from '../../../src/domain/receipt'
import { removeLine, restoreLine } from '../../../src/domain/receiptEdit'

const stockOf = (balances: Readonly<Record<string, number>>): StockView => ({
  batches: (code) => [{ batchNo: null, expiry: null, balance: balances[code] ?? 0 }] as never,
})
const item = (code: string, priceMinor = 100) => ({ code, priceMinor })
const stock = stockOf({ 'AAA-01': 2, 'BBB-01': 10, 'CCC-01': 1 })

/** Three items; the first is short by 3, covered by a substitute; the last goes below zero. */
function batch() {
  const head = { ...newIssueDraft(5, '2026-12-01'), rep: 'محمود', permits: ['10', '11'] }
  const short = addRequested(head, item('AAA-01'), 5, stock)
  const covered = addSubstitute(short, 'AAA-01', 'BBB-01', 3, stock)
  const both = addRequested(covered, item('CCC-01'), 4, stock)
  return issueNegative(both, 'CCC-01', 'حالة مستعجلة', stock)
}

describe('undo of a removed item', () => {
  it('brings back its place, quantity, substitute and reason', () => {
    const before = batch()
    for (const code of ['AAA-01', 'CCC-01']) {
      expect(restoreRequested(removeRequested(before, code), before, code, stock)).toEqual(before)
    }
  })

  it('keeps what was changed since, and never takes stock another item took', () => {
    const before = batch()
    const since = addRequested(removeRequested(before, 'AAA-01'), item('BBB-01'), 9, stock)
    const after = restoreRequested(since, before, 'AAA-01', stock)
    expect(after.requested.map((r) => [r.itemCode, r.qty])).toEqual([
      ['AAA-01', 5],
      ['CCC-01', 4],
      ['BBB-01', 9],
    ])
    expect(after.issued.find((l) => l.forItemCode === 'AAA-01')?.qty).toBe(1)
  })

  it('does nothing when the item is on the batch again', () => {
    const before = batch()
    const again = addRequested(removeRequested(before, 'CCC-01'), item('CCC-01'), 1, stock)
    expect(restoreRequested(again, before, 'CCC-01', stock)).toBe(again)
  })
})

describe('undo of a removed receipt line', () => {
  const draft = {
    ...newDraft('2026-12-01'),
    lines: [1, 2, 3].map((n) => ({ ...newLine(n), itemCode: `AAA-0${n}` })),
  }
  it('puts it back in its place, or last when the lines after it went too', () => {
    const [first, second, third] = draft.lines
    expect(restoreLine(removeLine(draft, 2), second!)).toEqual(draft)
    const one = { ...draft, lines: [first!] }
    expect(restoreLine(one, third!).lines.map((l) => [l.n, l.itemCode])).toEqual([
      [1, 'AAA-01'],
      [2, 'AAA-03'],
    ])
  })
})

describe('a corrected copy of a cancelled document', () => {
  it('has a new number and day, the same items, and is worked out on the stock of now', () => {
    const blank = newIssueDraft(9, '2026-12-22')
    const same = correctedIssue(batch(), blank, [item('AAA-01', 150)], stock)
    expect(same).toMatchObject({ number: 9, businessDate: '2026-12-22', rep: 'محمود' })
    expect(same.permits).toEqual(['10', '11'])
    expect(same.requested[0]).toMatchObject({ itemCode: 'AAA-01', qty: 5, priceMinor: 150 })
    expect(same.issued).toEqual(batch().issued)

    const plenty = stockOf({ 'AAA-01': 50, 'BBB-01': 50, 'CCC-01': 50 })
    const direct = correctedIssue(batch(), blank, [], plenty)
    expect(direct.issued.map((l) => [l.itemCode, l.qty, l.negativeReason])).toEqual([
      ['AAA-01', 5, null],
      ['CCC-01', 4, null],
    ])
  })

  it('keeps the lines of a receipt, dated today, against the price of now', () => {
    const line = { ...newLine(1), itemCode: 'AAA-01', priceMinor: 200, prevPriceMinor: 90 }
    const old = { ...newDraft('2026-12-01'), deliveryNo: '77', lines: [line] }
    const copy = correctedReceipt(old, '2026-12-22', [item('AAA-01', 120)])
    expect(copy).toMatchObject({ deliveryNo: '77', businessDate: '2026-12-22' })
    expect(copy.lines).toEqual([{ ...line, prevPriceMinor: 120 }])
  })
})
