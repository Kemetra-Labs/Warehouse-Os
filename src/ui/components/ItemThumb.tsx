import { usePhotos } from '../../data/PhotosProvider'
import styles from './ItemThumb.module.css'

export interface ItemThumbProps {
  readonly code: string
  readonly size?: 'sm' | 'md'
  /** Keep the place of a missing photo, so the rows of a list stay in line. */
  readonly keepPlace?: boolean
}

/**
 * An item's small photo beside its name. Decorative: the name says what the item is. A store with
 * no photos at all shows no empty places.
 */
export function ItemThumb({ code, size = 'md', keepPlace = false }: ItemThumbProps) {
  const { photos } = usePhotos()
  const photo = photos.get(code)
  const className = `${styles.thumb} ${styles[size]}`
  if (photo) {
    return <img className={className} src={photo.small} alt="" decoding="async" data-photo={code} />
  }
  if (!keepPlace || photos.size === 0) return null
  return <span className={`${className} ${styles.none}`} aria-hidden="true" />
}
