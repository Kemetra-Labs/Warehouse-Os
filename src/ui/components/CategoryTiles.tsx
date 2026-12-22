import { usePhotos } from '../../data/PhotosProvider'
import type { CategorySummary } from '../../domain/items'
import { ItemThumb } from './ItemThumb'
import styles from './CategoryTiles.module.css'

export interface CategoryTilesProps {
  readonly categories: readonly CategorySummary[]
  readonly chosen: string | null
  /** Null when the chosen one is pressed again: every category. */
  readonly onChoose: (name: string | null) => void
}

/** The categories as tiles, each with the photo of its first item that has one. */
export function CategoryTiles({ categories, chosen, onChoose }: CategoryTilesProps) {
  const { photos } = usePhotos()
  return (
    <div className={styles.tiles} role="group" aria-label="الفئات">
      {categories.map((c) => {
        const cover = c.codes.find((code) => photos.has(code))
        return (
          <button
            key={c.name}
            type="button"
            className={styles.tile}
            aria-pressed={chosen === c.name}
            onClick={() => onChoose(chosen === c.name ? null : c.name)}
          >
            {photos.size > 0 ? <ItemThumb code={cover ?? ''} keepPlace /> : null}
            <span className={styles.text}>
              <span className={styles.name}>{c.name}</span>
              <span className={styles.meta}>
                {c.count} صنف
                {c.needs > 0 ? <span className={styles.needs}> · {c.needs} ناقص</span> : null}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
