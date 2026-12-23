import { describe, expect, it } from 'vitest'
import { allDocuments, filterDocuments } from '../../../src/domain/documents'

const at = (ms: number) => ({ toMillis: () => ms })
const receipt = {
  id: 'r1',
  status: 'posted' as const,
  businessDate: '2026-12-01',
  postedAt: at(1_000),
  deliveryNo: '19808953',
  invoiceNo: 'INV-77',
  supplyOrderNo: '5150',
  supplier: 'المركز الدولي للمسامير',
  lines: [1, 2],
}
const batch = {
  id: 'b1',
  status: 'cancelled' as const,
  businessDate: '2026-12-02',
  postedAt: at(2_000),
  number: 11,
  rep: 'محمود السيد',
  permits: ['6001', '6002'],
  requested: [1],
}
const draft = { ...batch, id: 'b2', status: 'draft' as const, number: 12, postedAt: null }
const docs = allDocuments([receipt], [batch, draft])

describe('the documents of the store', () => {
  it('lists drafts first, then the last posted', () => {
    expect(docs.map((d) => d.key)).toEqual(['b-b2', 'b-b1', 'r-r1'])
  })

  it.each([
    ['a patient permit', '6002', ['b-b2', 'b-b1']],
    ['the representative', 'محمود', ['b-b2', 'b-b1']],
    ['the batch number', '11', ['b-b1']],
    ['the company', 'الدولى', ['r-r1']],
    ['a plural in its name', 'المسامير', ['r-r1']],
    ['the delivery number, in Arabic digits', '١٩٨٠٨٩٥٣', ['r-r1']],
    ['the invoice', 'inv-77', ['r-r1']],
    ['the supply order', '5150', ['r-r1']],
    ['nothing written on any', '9999', []],
    ['its day', '01/12', ['r-r1']],
    ['its whole date', '1/12/2026', ['r-r1']],
    ['its date with a short year', '01-12-26', ['r-r1']],
    ['its month', '12/2026', ['b-b2', 'b-b1', 'r-r1']],
    ['its month written year first', '2026/12', []],
    ['its month by name, in Arabic digits', 'ديسمبر ٢/١٢', ['b-b2', 'b-b1']],
    ['another month', '11/2026', []],
    ['another year', '01/12/2025', []],
    ['a sign that is no word', 'x', []],
  ])('finds a document by %s', (_what, text, keys) => {
    expect(filterDocuments(docs, null, text).map((d) => d.key)).toEqual(keys)
  })

  it('narrows to one kind', () => {
    expect(filterDocuments(docs, 'receipt', '').map((d) => d.key)).toEqual(['r-r1'])
  })
})

describe('a return to a company among the documents', () => {
  const permit = {
    id: 'sr-1',
    number: 3,
    day: '2026-11-30',
    postedAt: at(3_000),
    supplier: 'شركة الأمل',
    reason: 'مكسور',
    lines: [],
    cancelled: false,
    cancelReason: null,
    pieces: 0,
    valueMinor: 0,
  }
  const all = allDocuments([receipt], [], [], [permit])

  it('is listed by the time it was posted, and opens its own screen', () => {
    expect(all.map((d) => d.key)).toEqual(['s-sr-1', 'r-r1'])
    expect(all[0]).toMatchObject({
      kind: 'return',
      title: 'مرتجع للشركة · إذن 3',
      party: 'شركة الأمل',
      status: 'posted',
      link: '/company-return/sr-1',
    })
    expect(filterDocuments(all, 'return', 'نوفمبر').map((d) => d.key)).toEqual(['s-sr-1'])
  })
})
