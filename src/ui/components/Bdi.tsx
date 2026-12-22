import type { ReactNode } from 'react'
import styles from './Bdi.module.css'

/** An item code, a date or a size stays on one line; a longer number may have to break. */
const SHORT = 12

/** LTR isolate for codes, GTINs, batch numbers and sizes inside RTL text. */
export function Bdi({ children }: { readonly children: ReactNode }) {
  const short =
    typeof children === 'number' || (typeof children === 'string' && children.length <= SHORT)
  return (
    <bdi dir="ltr" className={short ? `${styles.bdi} ${styles.whole}` : styles.bdi}>
      {children}
    </bdi>
  )
}
