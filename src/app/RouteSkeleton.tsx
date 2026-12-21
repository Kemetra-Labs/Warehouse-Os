import styles from './RouteSkeleton.module.css'

/**
 * What a lazy screen shows while its code loads: the shape of a screen (a title and a few rows)
 * in flat panels, with the words for a screen reader.
 */
export function RouteSkeleton() {
  return (
    <div className={styles.skeleton} role="status" aria-busy="true" data-testid="route-skeleton">
      <span className={styles.hidden}>جاري التحميل...</span>
      <div className={`${styles.block} ${styles.title}`} aria-hidden="true" />
      <div className={styles.block} aria-hidden="true" />
      <div className={styles.block} aria-hidden="true" />
      <div className={styles.block} aria-hidden="true" />
    </div>
  )
}
