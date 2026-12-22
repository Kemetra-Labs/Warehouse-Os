import { Link } from 'react-router'
import styles from './BackLink.module.css'

export interface BackLinkProps {
  readonly to: string
  readonly label: string
}

/** The way up from a sub-screen, at its top. The chevron points back the way RTL reads. */
export function BackLink({ to, label }: BackLinkProps) {
  return (
    <nav className={styles.back} aria-label="رجوع">
      <Link to={to}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M6 3l5 5-5 5" />
        </svg>
        {label}
      </Link>
    </nav>
  )
}
