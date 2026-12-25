import { describe, expect, it } from 'vitest'
import { loans } from '../../../src/domain/loan'
import {
  paybackDocId,
  signedByDocument,
  signedPageSchema,
  toSignedPaper,
  unsignedVouchers,
  vouchers,
} from '../../../src/domain/signedPapers'
import { supplierReturns } from '../../../src/domain/supplierReturn'
import { voucherCode } from '../../../src/domain/voucherCode'
import { issueDoc, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const at = (day: string) => ts(Date.parse(`${day}T09:00:00Z`))
const line = (id: string, of: string, day: string, qty: number) =>
  mov({
    id,
    type: 'تسوية',
    qty,
    businessDate: day,
    postedAt: at(day),
    docNumber: '4',
    supplier: 'النور',
    source: { kind: 'manual', id: of },
  })
const movements = [
  line('sr-a-L1', 'sr-a', '2026-12-26', -1),
  line('ln-b-L1', 'ln-b', '2026-12-27', -3),
  line('ln-b-B-x-1', 'ln-b', '2026-12-28', 1),
]
const all = vouchers(
  [
    receiptDoc({ id: 'r-1', postedAt: at('2026-12-29') }),
    receiptDoc({ id: 'r-2', status: 'draft' }),
  ],
  [issueDoc({ id: 'i-1', postedAt: undefined })],
  supplierReturns(movements),
  loans(movements),
)

describe('vouchers', () => {
  it('are every permit that is printed, a payment back among them, and no draft', () => {
    expect(all.map((v) => v.docId)).toEqual(['i-1', 'r-1', 'ln-b-B-x', 'ln-b', 'sr-a'])
    for (const v of all) expect(v.code).toBe(voucherCode(v.docId))
    expect(all[2]).toMatchObject({ title: 'رجوع سلفة · إذن 4', party: 'النور' })
    expect(paybackDocId('ln-b', 'x')).toBe('ln-b-B-x')
  })

  it('open on their signed paper, a payment back on the page of its loan', () => {
    expect(all.map(toSignedPaper)).toEqual([
      '/issue/i-1#signed-i-1',
      '/receive/r-1#signed-r-1',
      '/loans/ln-b#signed-ln-b-B-x',
      '/loans/ln-b#signed-ln-b',
      '/company-return/sr-a#signed-sr-a',
    ])
  })
})

describe('unsignedVouchers', () => {
  it('leaves out what has a copy, and counts one the server has not stamped yet', () => {
    const signed = signedByDocument([{ id: 'p', docId: 'ln-b', at: 1 }])
    expect(unsignedVouchers(all, signed).map((v) => v.docId)).toEqual([
      'sr-a',
      'ln-b-B-x',
      'r-1',
      'i-1',
    ])
  })

  it('does not ask for the papers of before, by the day they were posted in Cairo', () => {
    const posted = (id: string, time: string, over = {}) =>
      receiptDoc({ id, postedAt: ts(Date.parse(time)), ...over })
    const rows = vouchers(
      [
        posted('before', '2026-12-24T21:59:00Z'),
        posted('first', '2026-12-24T22:01:00Z', { businessDate: '2026-12-01' }),
        posted('gone', '2026-12-26T09:00:00Z', { status: 'cancelled' }),
      ],
      [],
      [],
      [],
    )
    expect(unsignedVouchers(rows, new Map()).map((v) => v.docId)).toEqual(['first'])
  })
})

it('keeps the pages of a document in the order they were taken', () => {
  const pages = [
    { id: 'b', docId: 'r-1', at: 2 },
    { id: 'c', docId: 'r-2', at: 1 },
    { id: 'a', docId: 'r-1', at: 1 },
  ]
  expect(
    signedByDocument(pages)
      .get('r-1')
      ?.map((p) => p.id),
  ).toEqual(['a', 'b'])
  expect(signedPageSchema.safeParse({ id: 'a', docId: '', at: 1 }).success).toBe(false)
})
