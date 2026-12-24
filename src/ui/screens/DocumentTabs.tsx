import { Link } from 'react-router'
import type { DocumentKind } from '../../domain/documents'
import styles from './Documents.module.css'

export type DocumentTab = 'all' | DocumentKind | 'movements'

/** The search as the history entry holds it. Not in the address: it may be a patient's permit. */
export interface DocumentSearch {
  readonly q: string
  /** Written by typing in the field, not by a link. */
  readonly typed?: boolean
}

const TABS: readonly { readonly id: DocumentTab; readonly label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'receipt', label: 'استلام' },
  { id: 'issue', label: 'صرف' },
  { id: 'count', label: 'جرد' },
  { id: 'return', label: 'مرتجع' },
  { id: 'loan', label: 'سلف' },
  { id: 'movements', label: 'حركات الأصناف' },
]

function addressOf(tab: DocumentTab): string {
  if (tab === 'movements') return '/movements'
  return tab === 'all' ? '/documents' : `/documents?kind=${tab}`
}

/** The kinds of document, and the item movements behind them: one place, one row of links. */
export function DocumentTabs({
  current,
  text = '',
}: {
  readonly current: DocumentTab
  /** What is being searched for, kept when the kind changes. */
  readonly text?: string
}) {
  return (
    <nav className={styles.tabs} aria-label="نوع المستند">
      {TABS.map((t) => (
        <Link
          key={t.id}
          to={addressOf(t.id)}
          state={{ q: text } satisfies DocumentSearch}
          replace
          className={styles.tab}
          aria-current={t.id === current ? 'page' : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
