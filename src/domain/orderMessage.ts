/** The order as a message to the company: plain text, for WhatsApp or anywhere else. */
import { formatDay } from './fieldInput'

export interface MessageLine {
  readonly nameAr: string
  readonly size: string
  readonly code: string
  readonly qty: number
}

export function orderMessage(input: {
  /** The store and its hospital, as they sign themselves. */
  readonly from: string
  /** `YYYY-MM-DD` */
  readonly day: string
  readonly lines: readonly MessageLine[]
}): string {
  const lines = input.lines.map((l, i) => {
    const size = l.size.trim() === '' ? '' : ` - مقاس ${l.size.trim()}`
    return `${i + 1}. ${l.nameAr}${size} (كود ${l.code}): ${l.qty}`
  })
  return [
    'السلام عليكم،',
    `طلبية ${input.from} بتاريخ ${formatDay(input.day)}:`,
    '',
    ...lines,
    '',
    'برجاء تأكيد الاستلام وميعاد التوريد. شكراً.',
  ].join('\n')
}

export const whatsappLink = (text: string): string =>
  `https://wa.me/?text=${encodeURIComponent(text)}`
