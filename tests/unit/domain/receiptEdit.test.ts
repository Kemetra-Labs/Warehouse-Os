import { describe, expect, it } from 'vitest'
import {
  addLine,
  canAddLine,
  isBlankDraft,
  isExpired,
  joinPending,
  joinProblem,
  lineDiff,
  lineFromItem,
  patchLine,
  removeLine,
  resolveLine,
  reasonsFor,
  unresolvedLine,
  withFittingReasons,
} from '../../../src/domain/receiptEdit'
import { newDraft, newLine } from '../../../src/domain/receipt'
import type { Item } from '../../../src/domain/types'

const item = (code: string, over: Partial<Item> = {}): Item => ({
  code,
  page: 1,
  category: 'c',
  nameAr: `صنف ${code}`,
  nameEn: '',
  material: '',
  size: '',
  unit: 'قطعة',
  supplier: '',
  gtins: [],
  authorityCode: null,
  priceMinor: 1000,
  reorderManual: null,
  active: true,
  updatedAt: {},
  ...over,
})

describe('lineFromItem / unresolvedLine', () => {
  it('prefills price and previous price from the item and starts counting at 1', () => {
    const l = lineFromItem(3, item('AAA-01', { priceMinor: 1250 }), { gtin: '6001234567890' })
    expect(l).toMatchObject({
      n: 3,
      itemCode: 'AAA-01',
      scannedGtin: '6001234567890',
      priceMinor: 1250,
      prevPriceMinor: 1250,
      countedQty: 1,
      invoicedQty: 0,
      batchNo: null,
      expiry: null,
    })
  })

  it('carries GS1 batch and expiry, and an authority code as printed', () => {
    const l = lineFromItem(1, item('AAA-01'), {
      batchNo: 'B7',
      expiry: '2031-03-31',
      authorityCode: '70000409',
    })
    expect(l).toMatchObject({ batchNo: 'B7', expiry: '2031-03-31', authorityCode: '70000409' })
    expect(l.scannedGtin).toBeNull()
  })

  it('an unknown GTIN gives a line with no item', () => {
    expect(unresolvedLine(2, '6221234567893', {})).toMatchObject({
      n: 2,
      itemCode: null,
      scannedGtin: '6221234567893',
      countedQty: 1,
      priceMinor: 0,
    })
  })
})

describe('draft edits are immutable', () => {
  const base = newDraft('2026-10-12')

  it('addLine numbers the line after the last one', () => {
    const one = addLine(base, newLine(99))
    const two = addLine(one, newLine(99))
    expect(base.lines).toHaveLength(0)
    expect(two.lines.map((l) => l.n)).toEqual([1, 2])
  })

  it('patchLine changes one line and leaves the original alone', () => {
    const d = addLine(addLine(base, newLine(0)), newLine(0))
    const next = patchLine(d, 2, { countedQty: 5 })
    expect(next.lines[1]?.countedQty).toBe(5)
    expect(d.lines[1]?.countedQty).toBe(0)
    expect(next.lines[0]).toBe(d.lines[0])
  })

  it('removeLine renumbers so numbers stay 1..N', () => {
    const d = addLine(addLine(addLine(base, newLine(0)), newLine(0)), newLine(0))
    const next = removeLine(d, 2)
    expect(next.lines.map((l) => l.n)).toEqual([1, 2])
  })
})

describe('resolveLine', () => {
  it('sets the item, keeps a typed price, and fills the price when none was typed', () => {
    const unknown = { ...unresolvedLine(1, '6221234567893', {}), invoicedQty: 4 }
    const resolved = resolveLine(unknown, item('NAL-01', { priceMinor: 5000 }))
    expect(resolved).toMatchObject({
      itemCode: 'NAL-01',
      priceMinor: 5000,
      prevPriceMinor: 5000,
      scannedGtin: '6221234567893',
    })
    const typed = resolveLine(
      { ...unknown, priceMinor: 5200 },
      item('NAL-01', { priceMinor: 5000 }),
    )
    expect(typed).toMatchObject({ priceMinor: 5200, prevPriceMinor: 5000 })
  })
})

describe('expiry and add rules', () => {
  const line = (over: object) => ({ ...newLine(1), countedQty: 1, ...over })

  it('a month expiry covers the whole month', () => {
    expect(isExpired(line({ expiry: '2026-10' }), '2026-10-12')).toBe(false)
    expect(isExpired(line({ expiry: '2026-09' }), '2026-10-12')).toBe(true)
    expect(isExpired(line({ expiry: '2026-10-11' }), '2026-10-12')).toBe(true)
    expect(isExpired(line({ expiry: null }), '2026-10-12')).toBe(false)
    expect(isExpired(line({ expiry: 'junk' }), '2026-10-12')).toBe(false)
  })

  it('canAddLine blocks only an unreadable expiry; an expired batch is never blocked', () => {
    expect(canAddLine(line({ expiry: '2031-03' }))).toBe(true)
    expect(canAddLine(line({ expiry: '2026-01' }))).toBe(true)
    expect(canAddLine(line({ expiry: null }))).toBe(true)
    expect(canAddLine(line({ expiry: '2026-01', expiredReason: 'x' }))).toBe(true)
    expect(canAddLine(line({ expiry: 'junk' }))).toBe(false)
  })

  it('lineDiff is counted minus invoiced', () => {
    expect(lineDiff(line({ invoicedQty: 50, countedQty: 48 }))).toBe(-2)
  })
})

describe('joinProblem / joinPending: when a line being filled in may join the receipt', () => {
  const day = '2026-10-12'
  const ready = (over: object = {}) => ({
    ...newLine(1),
    itemCode: 'AAA-01',
    invoicedQty: 4,
    countedQty: 4,
    expiry: '2031-03',
    ...over,
  })

  it('a resolved line with an invoiced quantity and a readable expiry is ready', () => {
    expect(joinProblem(ready())).toBeNull()
  })

  it('batch and expiry are not required: posting accepts a line without them', () => {
    expect(joinProblem(ready({ batchNo: null, expiry: null }))).toBeNull()
  })

  it('a count that differs from the invoice is ready: the reason is asked for in the review', () => {
    expect(joinProblem(ready({ countedQty: 3 }))).toBeNull()
    expect(joinProblem(ready({ countedQty: 0 }))).toBeNull()
  })

  it.each([
    ['an unresolved GTIN', { itemCode: null }, 'اختار الصنف'],
    ['no invoiced quantity', { invoicedQty: 0 }, 'الكمية في الفاتورة'],
    ['an unreadable expiry', { expiry: '13/2031' }, 'الصلاحية'],
  ])('%s stays open and says why', (_, over, hint) => {
    const problem = joinProblem(ready(over))
    expect(problem).toContain(hint)
    expect(joinPending(newDraft(day), ready(over))).toBeNull()
  })

  it('an expired batch is ready, with or without a note', () => {
    expect(joinProblem(ready({ expiry: '2026-01' }))).toBeNull()
    expect(joinProblem(ready({ expiry: '2026-01', expiredReason: 'تعويض' }))).toBeNull()
  })

  it('joinPending returns a new draft with the line numbered last, and leaves the old one alone', () => {
    const base = addLine(newDraft(day), newLine(1))
    const next = joinPending(base, ready({ n: 9 }))
    expect(next?.lines.map((l) => l.n)).toEqual([1, 2])
    expect(base.lines).toHaveLength(1)
  })
})

describe('isBlankDraft', () => {
  it('a draft with no lines and no header text has nothing worth saving', () => {
    expect(isBlankDraft(newDraft('2026-10-12'))).toBe(true)
    expect(isBlankDraft({ ...newDraft('2026-10-12'), supplier: '  ' })).toBe(true)
  })

  it('any header text or any line makes it worth saving', () => {
    expect(isBlankDraft({ ...newDraft('2026-10-12'), deliveryNo: '19808953' })).toBe(false)
    expect(isBlankDraft({ ...newDraft('2026-10-12'), supplyOrderNo: 'A' })).toBe(false)
    expect(isBlankDraft(addLine(newDraft('2026-10-12'), newLine(1)))).toBe(false)
  })
})

describe('reasons for a difference', () => {
  const line = (invoicedQty: number, countedQty: number, diffReason: string | null = null) => ({
    ...newLine(1),
    invoicedQty,
    countedQty,
    diffReason,
  })
  const kept = (l: ReturnType<typeof line>) =>
    withFittingReasons(addLine(newDraft('2026-10-12'), l)).lines[0]?.diffReason

  it('offers reasons for the side the count is on, and none without a difference', () => {
    expect(reasonsFor(line(5, 4))).toContain('ناقص من المورد')
    expect(reasonsFor(line(5, 6))).toContain('زيادة من المورد')
    expect(reasonsFor(line(5, 5))).toEqual([])
    expect(reasonsFor(line(0, 5))).toEqual([])
  })

  it('drops a reason the counts no longer call for, and keeps what was typed by hand', () => {
    expect(kept(line(5, 4, 'تالف'))).toBe('تالف')
    expect(kept(line(5, 5, 'تالف'))).toBeNull()
    expect(kept(line(5, 6, 'تالف'))).toBeNull()
    expect(kept(line(5, 6, 'علبة هدية'))).toBe('علبة هدية')
    expect(kept(line(5, 5, 'علبة هدية'))).toBeNull()
  })

  it('returns the same draft when nothing changes', () => {
    const draft = addLine(newDraft('2026-10-12'), line(5, 4, 'لم يصل'))
    expect(withFittingReasons(draft)).toBe(draft)
  })
})
