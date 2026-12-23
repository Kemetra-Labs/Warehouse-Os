import { describe, expect, it } from 'vitest'
import { traceBatch } from '../../../src/domain/batchTrace'
import { describeDocument } from '../../../src/domain/itemHistory'
import { expiryAlerts } from '../../../src/domain/reports'
import {
  MAX_RETURN_LINES,
  newReturnId,
  nextReturnNumber,
  planReturnCancel,
  planSupplierReturn,
  returnProblems,
  supplierReturns,
  type ReturnInput,
} from '../../../src/domain/supplierReturn'
import { supplierStatements } from '../../../src/domain/supplierStatement'
import { entryMovementSchema } from '../../../src/domain/types'
import { item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const pick = (itemCode: string, qty: number) => ({
  itemCode,
  qty,
  batchNo: null,
  expiry: null,
  priceMinor: 1000,
})

const permit = (over: Partial<ReturnInput> = {}): ReturnInput => ({
  id: newReturnId('x'),
  number: 3,
  supplier: ' شركة الأمل ',
  reason: 'تالف',
  businessDate: '2026-10-12',
  lines: [pick('SCR-01', 2), pick('SCR-02', 1)],
  ...over,
})

const CTX = {
  today: '2026-10-12',
  uid: 'u',
  deviceId: 'd',
  movements: [
    mov({ itemCode: 'SCR-01', qty: 5, batchNo: 'B-1', expiry: '2027-01' }),
    mov({ itemCode: 'SCR-02', qty: 1 }),
  ],
}

const posted = (input = permit()) =>
  planSupplierReturn(input, CTX).map(({ id, movement }) =>
    mov({ id, ...movement, postedAt: ts(1_760_000_000_000) }),
  )

describe('returnProblems', () => {
  it('lets a whole permit through', () => {
    expect(returnProblems(permit(), CTX)).toEqual([])
  })

  it('refuses more than the store holds, an item’s lines summed', () => {
    const over = permit({ lines: [pick('SCR-01', 3), pick('SCR-01', 3)] })
    expect(returnProblems(over, CTX)).toEqual(['الصنف SCR-01: الرصيد 5 بس، ومكتوب 6.'])
  })

  it('refuses more of a batch than ever came of it', () => {
    const more = [mov({ qty: 9 }), ...CTX.movements]
    const lines = [{ ...pick('SCR-01', 6), batchNo: 'B-1', expiry: '2027-01' }]
    expect(returnProblems(permit({ lines }), { ...CTX, movements: more })).toEqual([
      'الصنف SCR-01: التشغيلة B-1 ما فيهاش غير 5، ومكتوب 6.',
    ])
  })

  it('does not count the permit’s own written lines against it', () => {
    const movements = [...CTX.movements, ...posted()]
    expect(returnProblems(permit(), { ...CTX, movements })).toEqual([])
    const next = permit({ id: newReturnId('y') })
    expect(returnProblems(next, { ...CTX, movements }).length).toBeGreaterThan(0)
  })

  it('asks for the company, a line, its quantity, the reason and a day that has come', () => {
    expect(returnProblems(permit({ supplier: ' ', reason: '', lines: [] }), CTX)).toHaveLength(3)
    expect(returnProblems(permit({ lines: [pick('SCR-01', 0)] }), CTX)).toHaveLength(1)
    expect(returnProblems(permit({ businessDate: '2026-10-13' }), CTX)).toHaveLength(1)
    const long = permit({ lines: Array.from({ length: MAX_RETURN_LINES + 1 }, () => pick('A', 1)) })
    expect(returnProblems(long, CTX)[0]).toContain(`${MAX_RETURN_LINES}`)
  })
})

describe('a permit in the journal', () => {
  it('takes each line off the stock, as movements the schema takes', () => {
    const planned = planSupplierReturn(permit(), CTX)
    expect(planned.map((p) => p.id)).toEqual(['sr-x-L1', 'sr-x-L2'])
    for (const { id, movement } of planned) {
      expect(entryMovementSchema.safeParse({ id, ...movement }).success).toBe(true)
    }
    expect(planned[0]?.movement).toMatchObject({
      type: 'تسوية',
      qty: -2,
      docNumber: '3',
      supplier: 'شركة الأمل',
      source: { kind: 'manual', id: 'sr-x' },
    })
  })

  it('is read back as one document, and numbered after it', () => {
    const [read] = supplierReturns([...posted(), mov()])
    expect(read).toMatchObject({
      id: 'sr-x',
      number: 3,
      supplier: 'شركة الأمل',
      pieces: 3,
      valueMinor: 3000,
      cancelled: false,
    })
    expect(read?.lines.map((l) => l.qty)).toEqual([2, 1])
    expect(nextReturnNumber(supplierReturns(posted()))).toBe(4)
    expect(nextReturnNumber([])).toBe(1)
  })

  it('is cancelled by reversing what still stands', () => {
    const rows = posted()
    const [read] = supplierReturns(rows)
    const why = { reason: 'اتسجّل غلط', today: '2026-10-13', uid: 'u', deviceId: 'd' }
    const planned = planReturnCancel(read!, rows, why)
    expect(planned.map((p) => [p.id, p.movement.qty])).toEqual([
      ['rev-sr-x-L1', 2],
      ['rev-sr-x-L2', 1],
    ])
    const after = [...rows, ...planned.map((p) => mov({ id: p.id, ...p.movement }))]
    const [cancelled] = supplierReturns(after)
    expect(cancelled).toMatchObject({ cancelled: true, cancelReason: 'اتسجّل غلط', pieces: 0 })
    expect(planReturnCancel(cancelled!, after, why)).toEqual([])
  })

  it('is named by itself wherever a movement is told', () => {
    const [first] = posted()
    expect(describeDocument(first!)).toEqual({
      label: 'مرتجع للشركة · إذن 3 · تالف',
      link: '/company-return/sr-x',
    })
  })
})

describe('in the company statement', () => {
  const period = { from: '2026-10-01', to: '2026-10-31' }

  it('is listed beside the receipts and netted against nothing', () => {
    const [own] = supplierStatements({
      receipts: [receiptDoc()],
      returns: supplierReturns(posted()),
      ...period,
    })
    expect(own?.returns.map((p) => p.number)).toEqual([3])
    expect(own).toMatchObject({ returnedPieces: 3, returnedMinor: 3000 })
  })

  it('gives a company with a permit only its own statement, and drops a cancelled one', () => {
    const returns = supplierReturns(posted())
    const [own] = supplierStatements({ receipts: [], returns, ...period })
    expect(own).toMatchObject({ name: 'شركة الأمل', receipts: [], returnedPieces: 3 })
    const cancelled = returns.map((p) => ({ ...p, cancelled: true }))
    expect(supplierStatements({ receipts: [], returns: cancelled, ...period })).toEqual([])
  })
})

describe('a batch sent back', () => {
  const batch = { batchNo: 'B-1', expiry: '2027-01' }
  const came = mov({ id: 'r1-L1', qty: 5, ...batch, source: { kind: 'receipt', id: 'r1' } })
  const other = mov({ id: 'r1-L2', qty: 9, source: { kind: 'receipt', id: 'r1' } })
  const back = (qty: number) => posted(permit({ lines: [{ ...pick('SCR-01', qty), ...batch }] }))
  const rows = [{ item: item('SCR-01'), balance: 9 }]

  it('leaves the expiry list once all of it went', () => {
    expect(expiryAlerts(rows, [came, other, ...back(2)], '2026-12-01')[0]?.atMost).toBe(3)
    expect(expiryAlerts(rows, [came, other, ...back(5)], '2026-12-01')).toEqual([])
  })

  it('is traced to the company, not to nobody', () => {
    const movements = [came, other, ...back(5)]
    const [trace] = traceBatch({ batchNo: 'B-1', rows, movements, issueBatches: [] })
    expect(trace).toMatchObject({ atMost: 0, sentBack: 5, writtenOff: 0, sentBackUnnamed: 0 })
  })
})
