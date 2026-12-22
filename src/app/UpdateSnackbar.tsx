import styles from './UpdatePrompt.module.css'

/** The snackbar itself, apart from the service worker so it can be tested and reused. */
export function UpdateSnackbar({
  onReload,
  onLater,
}: {
  readonly onReload: () => void
  readonly onLater?: () => void
}) {
  return (
    <div role="status" className={styles.snackbar}>
      <span className={styles.text}>فيه نسخة جديدة من الأبلكيشن</span>
      {onLater ? (
        <button type="button" className={styles.later} onClick={onLater}>
          بعدين
        </button>
      ) : null}
      <button type="button" className={styles.reload} onClick={onReload}>
        حدّث دلوقتي
      </button>
    </div>
  )
}
