const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
]

/** `2026-11` as "نوفمبر 2026". */
export const monthLabel = (month: string): string =>
  `${MONTHS[Number(month.slice(5, 7)) - 1] ?? month} ${month.slice(0, 4)}`

export const orDash = (n: number): string => (n === 0 ? '—' : String(n))
export const signedOrDash = (n: number): string => (n > 0 ? `+${n}` : orDash(n))
