import type { ChangeEvent, ReactNode } from 'react'
import styles from './PhotoPick.module.css'

export interface PhotoPickProps {
  readonly label: string
  /** Opens the camera at once instead of the photos. */
  readonly camera?: boolean
  readonly multiple?: boolean
  readonly disabled: boolean
  /** Never called with none. */
  readonly onPick: (files: readonly File[]) => void
}

/** A button that takes a photo, or chooses from the device's. */
export function PhotoPick(props: PhotoPickProps) {
  const { label, camera = false, multiple = false, disabled, onPick } = props
  const onChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = [...(e.target.files ?? [])]
    // Cleared, so the same file can be picked again after a failure.
    e.target.value = ''
    if (files.length > 0) onPick(files)
  }
  return (
    <label className={styles.pick} data-disabled={disabled || undefined}>
      {label}
      <input
        type="file"
        accept="image/*"
        capture={camera ? 'environment' : undefined}
        multiple={multiple}
        disabled={disabled}
        onChange={onChange}
      />
    </label>
  )
}

export function PhotoPicks({ children }: { readonly children: ReactNode }) {
  return <div className={styles.picks}>{children}</div>
}
