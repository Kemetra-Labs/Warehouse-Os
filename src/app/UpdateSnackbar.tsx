import styles from './UpdatePrompt.module.css'

/** The snackbar itself, apart from the service worker so it can be tested and reused. */
export function UpdateSnackbar({ onReload }: { readonly onReload: () => void }) {
  return (
    <div role="status" className={styles.snackbar}>
      <span className={styles.text}>فيه نسخة جديدة من الأبلكيشن</span>
      <button type="button" className={styles.reload} onClick={onReload}>
        حدّث دلوقتي
      </button>
    </div>
  )
}
