import type { Item } from './types'

/** An item's name and size in plain text: a control's name, a sheet's title, a printed line. */
export const itemLabel = (item: Pick<Item, 'nameAr' | 'size'>): string =>
  `${item.nameAr} ${item.size}`.trim()
