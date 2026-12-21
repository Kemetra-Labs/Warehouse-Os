import { describe, expect, it } from 'vitest'
import {
  addRequested,
  addSubstitute,
  aggregateRequested,
  issueNegative,
  parsePermit,
  removeRequested,
  removeSubstitute,
  setItemReason,
  setRequestedQty,
} from '../../../src/domain/issueEdit'
import { linesNeedingReason, takeQty } from '../../../src/domain/issueStock'
import { draftOf, priced, stockOf } from '../../helpers/issueFixtures'

const A = priced('AAA-01', 1000)
const stock = stockOf([
  { code: 'AAA-01', qty: 3, batchNo: 'OLD', expiry: '2027-01' },
  { code: 'AAA-01', qty: 10, batchNo: 'NEW', expiry: '2029-06' },
  { code: 'SUB-01', qty: 5, batchNo: 'S1', expiry: '2028-01' },
])
const shortStock = stockOf([{ code: 'AAA-01', qty: 4, batchNo: 'B1', expiry: '2028-01' }])
const withSub = (subQty: number) =>
  stockOf([
    { code: 'AAA-01', qty: 4, batchNo: 'B1', expiry: '2028-01' },
    { code: 'SUB-01', qty: subQty, batchNo: 'S1', expiry: '2028-01' },
  ])

describe('aggregation per item (FR-041)', () => {
  it('merges the same item into one line and sums its quantity', () => {
    const merged = aggregateRequested([
      { itemCode: 'AAA-01', qty: 2, priceMinor: 1000 },
      { itemCode: 'BBB-01', qty: 1, priceMinor: 500 },
      { itemCode: 'AAA-01', qty: 4, priceMinor: 1000 },
    ])
    expect(merged).toEqual([
      { itemCode: 'AAA-01', qty: 6, priceMinor: 1000 },
      { itemCode: 'BBB-01', qty: 1, priceMinor: 500 },
    ])
  })

  it('adding the same item from a second permit raises the one line', () => {
    let draft = addRequested(draftOf(), A, 2, stock)
    draft = addRequested(draft, A, 3, stock)
    expect(draft.requested).toEqual([{ itemCode: 'AAA-01', qty: 5, priceMinor: 1000 }])
  })

  it('ignores a quantity that is not a positive whole number', () => {
    const base = draftOf()
    expect(addRequested(base, A, 0, stock)).toBe(base)
    expect(addRequested(base, A, -2, stock)).toBe(base)
    expect(addRequested(base, A, 1.5, stock)).toBe(base)
  })

  it('does not mutate the draft it is given', () => {
    const base = draftOf()
    addRequested(base, A, 2, stock)
    expect(base.requested).toEqual([])
    expect(base.issued).toEqual([])
  })
})

describe('issuing by item and quantity (no batch)', () => {
  it('issues one line per item with no batch or expiry', () => {
    const draft = addRequested(draftOf(), A, 5, stock)
    expect(draft.issued).toEqual([
      {
        n: 1,
        itemCode: 'AAA-01',
        qty: 5,
        batchNo: null,
        expiry: null,
        forItemCode: null,
        negativeReason: null,
      },
    ])
  })

  it('caps at the item total across all its batches', () => {
    const draft = addRequested(draftOf(), A, 20, stock)
    expect(draft.issued.map((l) => l.qty)).toEqual([13])
  })

  it('takeQty caps at free stock unless overflow is allowed', () => {
    expect(takeQty(13, 20, false)).toBe(13)
    expect(takeQty(13, 20, true)).toBe(20)
    expect(takeQty(0, 2, false)).toBe(0)
  })
})

describe('a short item', () => {
  it('issues what is there and leaves the rest uncovered', () => {
    const draft = addRequested(draftOf(), A, 6, shortStock)
    expect(draft.issued.map((l) => l.qty)).toEqual([4])
    expect(draft.requested[0]?.qty).toBe(6)
  })

  it('a substitute is issued from the substitute item, tagged with the requested one', () => {
    const both = withSub(5)
    let draft = addRequested(draftOf(), A, 6, both)
    draft = addSubstitute(draft, 'AAA-01', 'SUB-01', 2, both)
    expect(draft.issued.map((l) => [l.itemCode, l.qty, l.forItemCode])).toEqual([
      ['AAA-01', 4, null],
      ['SUB-01', 2, 'AAA-01'],
    ])
    expect(draft.issued[1]).toMatchObject({
      batchNo: null,
      expiry: null,
      negativeReason: null,
    })
  })

  it('a substitute is capped at the shortage and at the substitute stock', () => {
    const both = withSub(1)
    let draft = addRequested(draftOf(), A, 6, both)
    draft = addSubstitute(draft, 'AAA-01', 'SUB-01', 9, both)
    expect(draft.issued.find((l) => l.itemCode === 'SUB-01')?.qty).toBe(1)
    // The substitute has nothing left, so a second pick changes nothing.
    expect(addSubstitute(draft, 'AAA-01', 'SUB-01', 1, both)).toBe(draft)
  })

  it('removing a substitute restores the shortage', () => {
    const both = withSub(5)
    let draft = addRequested(draftOf(), A, 6, both)
    draft = addSubstitute(draft, 'AAA-01', 'SUB-01', 2, both)
    draft = removeSubstitute(draft, 'AAA-01', 'SUB-01', both)
    expect(draft.issued.map((l) => l.itemCode)).toEqual(['AAA-01'])
  })

  it('lowering the requested quantity shrinks the issued lines', () => {
    let draft = addRequested(draftOf(), A, 5, stock)
    draft = setRequestedQty(draft, 'AAA-01', 2, stock)
    expect(draft.issued.map((l) => l.qty)).toEqual([2])
    expect(draft.requested[0]?.qty).toBe(2)
  })

  it('removing a requested item drops its lines and its substitutes', () => {
    const both = withSub(5)
    let draft = addRequested(draftOf(), A, 6, both)
    draft = addSubstitute(draft, 'AAA-01', 'SUB-01', 2, both)
    draft = removeRequested(draft, 'AAA-01')
    expect(draft.requested).toEqual([])
    expect(draft.issued).toEqual([])
  })
})

describe('issuing beyond the balance', () => {
  it('a negative issue covers the shortage from the item itself and carries the reason', () => {
    let draft = addRequested(draftOf(), A, 6, shortStock)
    draft = issueNegative(draft, 'AAA-01', 'مندوب مستعجل', shortStock)
    expect(draft.issued.reduce((s, l) => s + l.qty, 0)).toBe(6)
    expect(draft.issued.every((l) => l.negativeReason === 'مندوب مستعجل')).toBe(true)
  })

  it('a reason that is no longer needed is dropped when the quantity comes back within stock', () => {
    let draft = addRequested(draftOf(), A, 6, shortStock)
    draft = issueNegative(draft, 'AAA-01', 'مندوب مستعجل', shortStock)
    draft = setRequestedQty(draft, 'AAA-01', 3, shortStock)
    expect(draft.issued.map((l) => l.negativeReason)).toEqual([null])
  })

  it('setItemReason writes the reason on every line of the item', () => {
    let draft = addRequested(draftOf(), A, 5, stock)
    draft = setItemReason(draft, 'AAA-01', 'سبب')
    expect(draft.issued.map((l) => l.negativeReason)).toEqual(['سبب'])
  })
})

describe('the negative check sums per item', () => {
  const line = (
    n: number,
    qty: number,
    itemCode = 'AAA-01',
    forItemCode: string | null = null,
  ) => ({
    n,
    itemCode,
    qty,
    batchNo: null,
    expiry: null,
    forItemCode,
    negativeReason: null,
  })
  const one = stockOf([
    { code: 'AAA-01', qty: 5, batchNo: 'B1' },
    { code: 'AAA-01', qty: 5, batchNo: 'B2' },
  ])
  const flagged = (lines: ReturnType<typeof line>[]) => [...linesNeedingReason(lines, one)].sort()

  it('lines that fit the item total need no reason, whatever the batches', () => {
    expect(flagged([line(1, 4), line(2, 4)])).toEqual([])
  })

  it('lines that together go beyond the item total all need a reason', () => {
    expect(flagged([line(1, 6), line(2, 5)])).toEqual([1, 2])
  })

  it('a substitute serving two requested items counts against the substitute once', () => {
    expect(flagged([line(1, 6, 'AAA-01', 'X-1'), line(2, 6, 'AAA-01', 'Y-1')])).toEqual([1, 2])
  })

  it('an item the ledger does not know has no stock', () => {
    expect(flagged([line(1, 1, 'GHOST-01')])).toEqual([1])
  })
})

describe('permit numbers', () => {
  it('keeps digits only; Arabic-Indic digits are converted', () => {
    expect(parsePermit('12345')).toBe('12345')
    expect(parsePermit(' ١٢٣ ')).toBe('123')
    expect(parsePermit('12a')).toBeNull()
    expect(parsePermit('')).toBeNull()
    expect(parsePermit('4 5')).toBeNull()
  })
})
