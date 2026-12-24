import type { Item } from '../../domain/types'

/** Where to find the item, at the end of its details; nothing when no place is set. */
export function ItemPlace({ item }: { readonly item: Pick<Item, 'location'> }) {
  if (!item.location) return null
  return (
    <span data-testid="item-place">
      {' · المكان: '}
      <b>
        <bdi>{item.location}</bdi>
      </b>
    </span>
  )
}
