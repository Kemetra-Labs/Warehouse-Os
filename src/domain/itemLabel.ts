import type { Item } from './types'

const LRM = '\u200E'

/**
 * A size or a document number inside plain Arabic text. Without the marks "4.5 × 9" reads
 * "9 × 4.5" and "2026-118" reads "118-2026", on paper and in Excel alike.
 */
export const ltr = (text: string): string =>
  text.trim() === '' ? '' : `${LRM}${text.trim()}${LRM}`

/** An item's name and size in plain text: a control's name, a sheet's title, a printed line. */
export const itemLabel = (item: Pick<Item, 'nameAr' | 'size'>): string =>
  `${item.nameAr} ${ltr(item.size)}`.trim()
