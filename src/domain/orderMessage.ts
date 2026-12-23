/** The order as a message to the company: plain text, for WhatsApp or anywhere else. */
import { formatDay } from './fieldInput'
import { ltr } from './itemLabel'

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
    // With the direction marks: "4.5 × 12" must not read "12 × 4.5" to the company.
    const size = l.size.trim() === '' ? '' : ` - مقاس ${ltr(l.size)}`
    return `${i + 1}. ${l.nameAr}${size} (كود ${ltr(l.code)}): ${l.qty}`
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

/** Past this a link may be cut short on the way: such an order is copied and pasted instead. */
export const MAX_LINK = 8_000

export const whatsappLink = (text: string): string =>
  `https://wa.me/?text=${encodeURIComponent(text)}`
