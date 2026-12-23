import { describe, expect, it } from 'vitest'
import { orderMessage, whatsappLink } from '../../../src/domain/orderMessage'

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
