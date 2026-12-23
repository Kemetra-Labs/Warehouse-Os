import { describe, expect, it } from 'vitest'
import { supplierStatements } from '../../../src/domain/supplierStatement'
import { receiptDoc } from '../../helpers/exportFixtures'

const OCTOBER = { from: '2026-10-01', to: '2026-10-31' }
const [first, second] = receiptDoc().lines
const line = (n: number, invoicedQty: number, countedQty: number, priceMinor = 5_000) => ({
  ...second!,
  n,
  invoicedQty,
  countedQty,
  priceMinor,
})

describe('supplierStatements', () => {
  it('sets what the invoices say against what was counted, with the value short', () => {
    const [s] = supplierStatements({ receipts: [receiptDoc()], ...OCTOBER })
    expect(s).toMatchObject({
      name: 'شركة الأمل',
      invoiced: 14,
      counted: 12,
      short: 2,
      over: 0,
      invoicedMinor: 145_500,
      shortMinor: 25_100,
    })
    expect(s?.differences).toEqual([
      expect.objectContaining({
        receiptId: 'r1',
        n: 1,
        day: '2026-10-12',
        deliveryNo: 'D-77/2',
        invoiceNo: 'INV-9',
        itemCode: 'SCR-01',
        short: 2,
        shortMinor: 25_100,
        reason: 'ناقص من المورد',
      }),
    ])
  })

  it('never pays for a shortage with pieces too many of another line', () => {
    const receipts = [receiptDoc({ lines: [line(1, 10, 7), line(2, 5, 8)] })]
    const [s] = supplierStatements({ receipts, ...OCTOBER })
    expect(s).toMatchObject({ short: 3, over: 3, shortMinor: 15_000, overMinor: 15_000 })
    expect(s?.differences).toHaveLength(2)
  })

  it('leaves out drafts, cancelled receipts and other days', () => {
    const receipts = [
      receiptDoc({ id: 'a', status: 'draft' }),
      receiptDoc({ id: 'b', status: 'cancelled' }),
      receiptDoc({ id: 'c', businessDate: '2026-09-30' }),
      receiptDoc({ id: 'd', businessDate: '2026-11-01' }),
    ]
    expect(supplierStatements({ receipts, ...OCTOBER })).toEqual([])
  })

  it('takes one company written two ways as one, and keeps a missing name apart', () => {
    const receipts = [
      receiptDoc({ id: 'a', lines: [first!] }),
      receiptDoc({ id: 'b', businessDate: '2026-10-02' }),
      receiptDoc({ id: 'c', supplier: ' شركه  الامل.' }),
      receiptDoc({ id: 'd', supplier: '\u200f' }),
    ]
    const all = supplierStatements({ receipts, ...OCTOBER })
    expect(all.map((s) => [s.name, s.receipts.map((r) => r.id)])).toEqual([
      ['شركة الأمل', ['b', 'a', 'c']],
      ['من غير شركة', ['d']],
    ])
    expect(all[0]?.spellings).toEqual(['شركه  الامل.'])
  })
})
