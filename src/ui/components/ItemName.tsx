import type { Item } from '../../domain/types'
import styles from './ItemName.module.css'
import { SizeText } from './SizeText'

/** The item's size as a solid label: two items often share a name and differ only by this. */
export function SizeBadge({ size }: { readonly size: string }) {
  const text = size.trim()
  if (text === '') return null
  return (
    <span className={styles.size} data-testid="size">
      <SizeText size={text} />
    </span>
  )
}

/** An item's name with its size beside it, wherever an item is listed or picked. */
export function ItemName({ item }: { readonly item: Pick<Item, 'nameAr' | 'size'> }) {
  return (
    <>
      {item.nameAr}
      {item.size.trim() === '' ? null : ' '}
      <SizeBadge size={item.size} />
    </>
  )
}
