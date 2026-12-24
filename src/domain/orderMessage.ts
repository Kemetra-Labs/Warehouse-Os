/** What is asked of a company, as a message: plain text, for WhatsApp or anywhere else. */
import { countOf } from './arabicCount'
import { formatDay, formatExpiry } from './fieldInput'
import { ltr } from './itemLabel'

export interface MessageLine {
  readonly nameAr: string
  readonly size: string
  readonly code: string
  readonly qty: number
}

interface MessageInput<Line> {
  /** The store and its hospital, as they sign themselves. */
  readonly from: string
  /** `YYYY-MM-DD` */
  readonly day: string
  readonly lines: readonly Line[]
}

/** With the direction marks: "4.5 × 12" must not read "12 × 4.5" to the company. */
const nameOf = (l: MessageLine): string => {
  const size = l.size.trim() === '' ? '' : ` - مقاس ${ltr(l.size)}`
  return `${l.nameAr}${size} (كود ${ltr(l.code)})`
}

export function orderMessage(input: MessageInput<MessageLine>): string {
  const lines = input.lines.map((l, i) => `${i + 1}. ${nameOf(l)}: ${l.qty}`)
  return [
    'السلام عليكم،',
    `طلبية ${input.from} بتاريخ ${formatDay(input.day)}:`,
    '',
    ...lines,
    '',
    'برجاء تأكيد الاستلام وميعاد التوريد. شكراً.',
  ].join('\n')
}

export interface ReplacementMessageLine extends MessageLine {
  readonly batchNo: string | null
  readonly expiry: string | null
}

/** The request to change batches near their expiry. */
export function replacementMessage(input: MessageInput<ReplacementMessageLine>): string {
  const lines = input.lines.map((l, i) => {
    const batch = l.batchNo === null ? '' : ` - تشغيلة ${ltr(l.batchNo)}`
    const expiry = ` - صلاحية ${ltr(formatExpiry(l.expiry))}`
    return `${i + 1}. ${nameOf(l)}${batch}${expiry}: ${countOf(l.qty, 'piece')}`
  })
  return [
    'السلام عليكم،',
    `طلب استبدال من ${input.from} بتاريخ ${formatDay(input.day)}.`,
    'التشغيلات دي قربت تنتهي أو انتهت، وبرجاء استبدالها بتشغيلات صلاحيتها أطول:',
    '',
    ...lines,
    '',
    'برجاء الرد بالموافقة وميعاد الاستبدال. شكراً.',
  ].join('\n')
}

/** Past this a link may be cut short on the way: such an order is copied and pasted instead. */
export const MAX_LINK = 8_000

export const whatsappLink = (text: string): string =>
  `https://wa.me/?text=${encodeURIComponent(text)}`
