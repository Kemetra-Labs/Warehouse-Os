import { describe, expect, it } from 'vitest'
import { orderMessage, replacementMessage, whatsappLink } from '../../../src/domain/orderMessage'

const text = orderMessage({
  from: 'مخزن - مستشفى',
  day: '2026-12-23',
  lines: [
    { nameAr: 'مسمار', size: '4.5 × 12', code: 'SCR-01', qty: 6 },
    { nameAr: 'شريحة', size: ' ', code: 'PL-2', qty: 1 },
  ],
})

describe('orderMessage', () => {
  it('lists each item with its size, code and quantity', () => {
    expect(text.split('\n')).toEqual([
      'السلام عليكم،',
      'طلبية مخزن - مستشفى بتاريخ 23/12/2026:',
      '',
      '1. مسمار - مقاس \u200e4.5 × 12\u200e (كود \u200eSCR-01\u200e): 6',
      '2. شريحة (كود \u200ePL-2\u200e): 1',
      '',
      'برجاء تأكيد الاستلام وميعاد التوريد. شكراً.',
    ])
  })

  it('is carried whole in the link, without a number: the person picks the contact', () => {
    const link = whatsappLink(text)
    expect(link.startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(link.slice('https://wa.me/?text='.length))).toBe(text)
  })
})

describe('replacementMessage', () => {
  it('names the batch and its expiry, and leaves out a batch number that was not written', () => {
    const lines = replacementMessage({
      from: 'مخزن - مستشفى',
      day: '2026-12-24',
      lines: [
        { nameAr: 'مسمار', size: '4.5', code: 'S-1', batchNo: 'B-7', expiry: '2027-02', qty: 4 },
        { nameAr: 'شريحة', size: '', code: 'P-2', batchNo: null, expiry: '2027-03', qty: 1 },
      ],
    }).split('\n')
    expect(lines[1]).toBe('طلب استبدال من مخزن - مستشفى بتاريخ 24/12/2026.')
    expect(lines.slice(4, 6)).toEqual([
      '1. مسمار - مقاس \u200e4.5\u200e (كود \u200eS-1\u200e) - تشغيلة \u200eB-7\u200e - صلاحية \u200e02/2027\u200e: 4 قطع',
      '2. شريحة (كود \u200eP-2\u200e) - صلاحية \u200e03/2027\u200e: قطعة واحدة',
    ])
  })
})
