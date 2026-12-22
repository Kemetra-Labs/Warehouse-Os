import { HOSPITAL_NAME } from '../app/nav'
import { toMillis } from '../data/convert'
import type { MovementDoc } from '../data/deriveLedger'
import { cairoToday } from '../domain/dates'
import { formatDay } from '../domain/fieldInput'
import type { IssuedLine } from '../domain/types'

/**
 * What the two forms of an official document share: the Excel file and the page the browser
 * prints. Kept free of exceljs, so printing a page never loads it.
 */

/** The official header block (contracts/excel-exports.md §1), rows 1-3. */
export const HEADER_LINES: readonly string[] = [
  'وزارة الصحة والسكان',
  'مديرية الشئون الصحية بالقليوبية',
  HOSPITAL_NAME,
]

export const ISSUE_COLUMNS = [
  'م',
  'ص',
  'الكود',
  'الصنف',
  'الكمية',
  'سعر الوحدة',
  'القيمة',
  'بدل عن',
] as const
export const ISSUE_SIGNATURES = ['أمين المخزن', 'المندوب'] as const

export const RECEIPT_COLUMNS = [
  'م',
  'ص',
  'الكود',
  'الصنف',
  'التشغيلة',
  'الصلاحية',
  'الكمية بالفاتورة',
  'الكمية المستلمة',
  'سعر الوحدة',
  'القيمة',
  'ملاحظة الفرق',
] as const
export const RECEIPT_SIGNATURES = ['أمين المخزن', 'مندوب الشركة', 'يعتمد'] as const

export class PrintError extends Error {}

interface StatusSource {
  readonly status: 'draft' | 'posted' | 'cancelled'
  readonly businessDate: string
  readonly postedAt: unknown
  readonly cancelledAt: unknown
  readonly cancelReason: string | null
}

const dayOf = (at: unknown, fallback: string): string => {
  const ms = toMillis(at)
  return ms > 0 ? cairoToday(new Date(ms)) : fallback
}

/** `معتمد 12/10/2026`, or `ملغي 13/10/2026 — السبب`. A draft has no print. */
export function statusLine(doc: StatusSource): string {
  if (doc.status === 'draft') throw new PrintError('المسودة ما بتتطبعش. اعتمد المستند الأول.')
  if (doc.status === 'posted') return `معتمد ${formatDay(dayOf(doc.postedAt, doc.businessDate))}`
  const reason = doc.cancelReason?.trim() ? ` — ${doc.cancelReason.trim()}` : ''
  return `ملغي ${formatDay(dayOf(doc.cancelledAt, doc.businessDate))}${reason}`
}

/**
 * The unit price of every issued line, from its movement `{batchId}-L{n}`. An issue line stores
 * no price of its own, and a posted document never reads the item's live price (constitution II).
 * Null while a movement is missing: the prices are not known yet.
 */
export function issuePrices(
  batch: { readonly id: string; readonly issued: readonly Pick<IssuedLine, 'n'>[] },
  movements: readonly MovementDoc[],
): ReadonlyMap<number, number> | null {
  const byId = new Map(movements.map((m) => [m.id, m]))
  const out = new Map<number, number>()
  for (const line of batch.issued) {
    const movement = byId.get(`${batch.id}-L${line.n}`)
    if (!movement) return null
    out.set(line.n, movement.priceMinor)
  }
  return out
}
