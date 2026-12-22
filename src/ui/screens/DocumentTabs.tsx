import { Link } from 'react-router'
import type { DocumentKind } from '../../domain/documents'
import styles from './Documents.module.css'

export type DocumentTab = 'all' | DocumentKind | 'movements'

const TABS: readonly { readonly id: DocumentTab; readonly label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'receipt', label: 'استلام' },
  { id: 'issue', label: 'صرف' },
  { id: 'count', label: 'جرد' },
  { id: 'movements', label: 'حركات الأصناف' },
]

function addressOf(tab: DocumentTab, text: string): string {
  if (tab === 'movements') return '/movements'
  const params = new URLSearchParams()
  if (tab !== 'all') params.set('kind', tab)
  if (text !== '') params.set('q', text)
  const query = params.toString()
  return query === '' ? '/documents' : `/documents?${query}`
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
          to={addressOf(t.id, text)}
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
