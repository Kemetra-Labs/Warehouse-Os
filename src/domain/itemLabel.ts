import type { Item } from './types'

const LRM = '\u200E'
const RLM = '\u200F'

/**
 * A size or a document number inside plain Arabic text. Without the marks "4.5 × 9" reads
 * "9 × 4.5" and "2026-118" reads "118-2026", on paper and in Excel alike.
 */
export const ltr = (text: string): string =>
  text.trim() === '' ? '' : `${LRM}${text.trim()}${LRM}`

/** As `ltr`, closed on the outside: a date after it would else change places with the number. */
const isolated = (no: string): string => `${RLM}${ltr(no)}${RLM}`

/** A paper's number inside a sentence. Only one written in parts (`2026-118`) can be turned round. */
export const docNo = (no: string): string =>
  /^[\p{L}\d]*$/u.test(no.trim()) ? no.trim() : isolated(no)

/** A name without the hidden marks, for a file. */
export const unmarked = (text: string): string => text.replace(/[\u200E\u200F]/g, '')

/** The same, and a dash while the paper has none. */
export const paperNo = (no: string | null | undefined): string => docNo(no ?? '') || '—'

/** A number written with dashes or slashes (`2026-118`, `INV-9`), wherever it stands in a sentence. */
export const ltrNumbers = (text: string): string =>
  text.replace(/(?=[A-Za-z/-]*\d)[A-Za-z\d]+(?:[-/][A-Za-z\d]+)+/g, isolated)

/** An item's name and size in plain text: a control's name, a sheet's title, a printed line. */
export const itemLabel = (item: Pick<Item, 'nameAr' | 'size'>): string =>
  `${item.nameAr} ${ltr(item.size)}`.trim()
