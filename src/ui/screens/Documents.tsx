import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router'
import { useData, type DataStatus } from '../../data/DataProvider'
import { countOf } from '../../domain/arabicCount'
import {
  allDocuments,
  filterDocuments,
  type DocumentKind,
  type StoreDocument,
} from '../../domain/documents'
import { formatDay } from '../../domain/fieldInput'
import { supplierReturns } from '../../domain/supplierReturn'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import styles from './Documents.module.css'
import { DOCUMENT_ICONS } from './documentIcons'
import { DocumentsTable } from './DocumentsTable'
import { DocumentTabs, type DocumentSearch } from './DocumentTabs'
import { useWide } from './movements/useWide'
import { usePageBar } from '../components/PageBar'

const PAGE = 40

function Row({ doc }: { readonly doc: StoreDocument }) {
  return (
    <li>
      <Link to={doc.link} className={styles.row} data-testid="document">
        <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true" focusable="false">
          <path d={DOCUMENT_ICONS[doc.kind]} />
        </svg>
        <span className={styles.text}>
          <b>{doc.title}</b>
          <span className={styles.party}>
            {doc.party} · {countOf(doc.items, 'item')}
          </span>
          {doc.numbers.length > 0 ? (
            <span className={styles.numbers}>
              {doc.kind === 'issue' ? 'أذون' : 'فاتورة'} <Bdi>{doc.numbers.join(', ')}</Bdi>
            </span>
          ) : null}
        </span>
        <span className={styles.end}>
          <Bdi>{formatDay(doc.businessDate)}</Bdi>
          {doc.status === 'cancelled' ? <b className={styles.cancelled}>ملغي</b> : null}
          {doc.status === 'draft' ? <b className={styles.draft}>مسودة</b> : null}
        </span>
      </Link>
    </li>
  )
}

export interface DocumentsViewProps {
  readonly status: DataStatus
  readonly documents: readonly StoreDocument[]
  readonly kind: DocumentKind | null
  readonly text: string
  readonly onText: (text: string) => void
}

/** Every receipt, issue batch, count and company return, found by what is written on it. */
export function DocumentsView({ status, documents, kind, text, onText }: DocumentsViewProps) {
  usePageBar('المستندات')
  const wide = useWide()
  const shown = useMemo(() => filterDocuments(documents, kind, text), [documents, kind, text])
  // How far down "شوف أكتر" went; another search starts again from the top.
  const list = `${kind ?? ''}|${text}`
  const [more, setMore] = useState({ list, count: PAGE })
  const count = more.list === list ? more.count : PAGE

  let body
  if (status === 'loading') {
    body = <p className={styles.empty}>جاري التحميل...</p>
  } else if (documents.length === 0) {
    body = (
      <p className={styles.empty}>
        لسه مفيش مستندات. أول ما <Link to="/receive">تستلم طلبية</Link> أو{' '}
        <Link to="/issue">تصرف لمندوب</Link> هتلاقيها هنا.
      </p>
    )
  } else if (shown.length === 0) {
    body = (
      <p className={styles.empty} data-testid="documents-none">
        مفيش مستند بالرقم أو الاسم أو التاريخ ده. لو بتدوّر على صنف، شوف{' '}
        <Link to="/movements">حركات الأصناف</Link>.
      </p>
    )
  } else {
    body = (
      <>
        {wide ? (
          <DocumentsTable documents={shown.slice(0, count)} />
        ) : (
          <ul className={styles.rows} aria-label="المستندات">
            {shown.slice(0, count).map((d) => (
              <Row key={d.key} doc={d} />
            ))}
          </ul>
        )}
        {shown.length > count ? (
          <Button onClick={() => setMore({ list, count: count + PAGE })}>
            شوف أكتر ({shown.length - count})
          </Button>
        ) : null}
      </>
    )
  }

  return (
    <section data-column="desk" className={styles.screen} aria-labelledby="documents-title">
      <header className={styles.head}>
        <h1 data-page-title id="documents-title" className={styles.title}>
          المستندات
        </h1>
        {documents.length > 0 ? (
          <p className={styles.count} aria-live="polite">
            <Bdi>{shown.length}</Bdi> مستند
          </p>
        ) : null}
      </header>
      <DocumentTabs current={kind ?? 'all'} text={text} />
      <input
        type="search"
        className={styles.search}
        dir="auto"
        autoComplete="off"
        enterKeyHint="search"
        aria-label="دوّر في المستندات"
        placeholder="رقم، مندوب، شركة، أو شهر 12/2026"
        value={text}
        onChange={(e) => onText(e.target.value)}
      />
      {body}
    </section>
  )
}

const KINDS: ReadonlySet<string> = new Set<DocumentKind>(['receipt', 'issue', 'count', 'return'])

/**
 * The screen (`/documents`). The kind lives in the address and the search in the history entry, so
 * coming back from a document lands on the same list. The field keeps its own copy of the text: the
 * router applies an entry late, and a field drawn from it would drop fast typing.
 */
export default function Documents() {
  const { status, receipts, issueBatches, counts, movements } = useData()
  const [params, setParams] = useSearchParams()
  const { key, state } = useLocation()
  const search = state as DocumentSearch | null
  const arrivedBy = useNavigationType()
  const documents = useMemo(
    () => allDocuments(receipts, issueBatches, counts, supplierReturns(movements)),
    [receipts, issueBatches, counts, movements],
  )
  const kind = params.get('kind') ?? ''
  const q = search?.q ?? ''
  const [text, setText] = useState(q)
  // An entry that did not come from typing here (a link, back) sets the field.
  const [shownKey, setShownKey] = useState(key)
  if (shownKey !== key) {
    setShownKey(key)
    // The mark stays on its history entry, so back to it (POP) is not typing.
    if (search?.typed !== true || arrivedBy === 'POP') setText(q)
  }
  return (
    <DocumentsView
      status={status}
      documents={documents}
      kind={KINDS.has(kind) ? (kind as DocumentKind) : null}
      text={text}
      onText={(typed) => {
        setText(typed)
        const entry: DocumentSearch = { q: typed, typed: true }
        setParams((current) => current, { replace: true, state: entry })
      }}
    />
  )
}
