import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router'
import { useData, type DataStatus } from '../../data/DataProvider'
import { useSettlements } from '../../data/SettlementsProvider'
import { countOf } from '../../domain/arabicCount'
import {
  allDocuments,
  filterDocuments,
  filterRecords,
  foundNotes,
  type DocumentKind,
  type StoreDocument,
} from '../../domain/documents'
import { formatDay } from '../../domain/fieldInput'
import { ledgerRecords } from '../../domain/ledgerRecords'
import { loans } from '../../domain/loan'
import { settlementsOnReceipts } from '../../domain/missing'
import { supplierReturns } from '../../domain/supplierReturn'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import styles from './Documents.module.css'
import { DOCUMENT_ICONS } from './documentIcons'
import { DocumentsTable } from './DocumentsTable'
import { FoundNotes } from './FoundNotes'
import { DocumentTabs, type DocumentSearch } from './DocumentTabs'
import { useWide } from './movements/useWide'
import { usePageBar } from '../components/PageBar'

const PAGE = 40

const NUMBERS: Partial<Readonly<Record<StoreDocument['kind'], string>>> = {
  issue: 'أذون',
  receipt: 'فاتورة',
}

function Row({ doc, text }: { readonly doc: StoreDocument; readonly text: string }) {
  return (
    <li>
      <Link to={doc.link} className={styles.row} data-testid="document">
        <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true" focusable="false">
          <path d={DOCUMENT_ICONS[doc.kind]} />
        </svg>
        <span className={styles.text}>
          <b>{doc.title}</b>
          <span className={styles.party}>
            {[doc.party, doc.item ?? countOf(doc.items, 'item')]
              .filter((t) => t !== '')
              .join(' · ')}
          </span>
          {doc.numbers.length > 0 ? (
            <span className={styles.numbers}>
              {NUMBERS[doc.kind] ?? 'رقم'} <Bdi>{doc.numbers.join(', ')}</Bdi>
            </span>
          ) : null}
          <FoundNotes notes={foundNotes(doc, text)} />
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
  /** Lines of the ledger with no document of their own: only a search brings them. */
  readonly records?: readonly StoreDocument[]
  readonly kind: DocumentKind | null
  readonly text: string
  readonly onText: (text: string) => void
}

const NO_RECORDS: readonly StoreDocument[] = []

/** Every document of the store, found by what is written on it. */
export function DocumentsView({
  status,
  documents,
  records = NO_RECORDS,
  kind,
  text,
  onText,
}: DocumentsViewProps) {
  usePageBar('المستندات')
  const wide = useWide()
  const shown = useMemo(
    () => [
      ...filterDocuments(documents, kind, text),
      ...(kind === null ? filterRecords(records, text) : []),
    ],
    [documents, records, kind, text],
  )
  // How far down "شوف أكتر" went; another search starts again from the top.
  const list = `${kind ?? ''}|${text}`
  const [more, setMore] = useState({ list, count: PAGE })
  const count = more.list === list ? more.count : PAGE

  let body
  if (status === 'loading') {
    body = <p className={styles.empty}>جاري التحميل...</p>
  } else if (documents.length === 0 && (records.length === 0 || kind !== null)) {
    body = (
      <p className={styles.empty}>
        لسه مفيش مستندات. أول ما <Link to="/receive">تستلم طلبية</Link> أو{' '}
        <Link to="/issue">تصرف لمندوب</Link> هتلاقيها هنا.
      </p>
    )
  } else if (documents.length === 0 && text.trim() === '') {
    body = (
      <p className={styles.empty}>
        لسه مفيش مستندات على البرنامج. اكتب رقم أو اسم أو كلمة فوق تدوّر في الحركات المتسجّلة.
      </p>
    )
  } else if (shown.length === 0) {
    body = (
      <p className={styles.empty} data-testid="documents-none">
        مفيش مستند بالرقم أو الاسم أو الكلمة أو التاريخ ده. لو بتدوّر على صنف، شوف{' '}
        <Link to="/movements">حركات الأصناف</Link>.
      </p>
    )
  } else {
    body = (
      <>
        {wide ? (
          <DocumentsTable documents={shown.slice(0, count)} text={text} />
        ) : (
          <ul className={styles.rows} aria-label="المستندات">
            {shown.slice(0, count).map((d) => (
              <Row key={d.key} doc={d} text={text} />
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
        {shown.length > 0 || documents.length > 0 ? (
          <p className={styles.count} aria-live="polite">
            <Bdi>{shown.length}</Bdi> مستند
          </p>
        ) : null}
      </header>
      <Link to="/signed" className={styles.scan}>
        افتح إذن من باركود الورقة
      </Link>
      <DocumentTabs current={kind ?? 'all'} text={text} />
      <input
        type="search"
        className={styles.search}
        // Empty, "auto" would put the Arabic hint at the left.
        dir={text === '' ? 'rtl' : 'auto'}
        autoComplete="off"
        enterKeyHint="search"
        aria-label="دوّر في المستندات"
        placeholder="رقم، اسم، كلمة من ملاحظة، أو 12/2026"
        value={text}
        onChange={(e) => onText(e.target.value)}
      />
      {body}
    </section>
  )
}

const KINDS: ReadonlySet<string> = new Set<DocumentKind>([
  'receipt',
  'issue',
  'count',
  'return',
  'loan',
])

/**
 * The screen (`/documents`). The kind lives in the address and the search in the history entry, so
 * coming back from a document lands on the same list. The field keeps its own copy of the text: the
 * router applies an entry late, and a field drawn from it would drop fast typing.
 */
export default function Documents() {
  const { status, items, receipts, issueBatches, counts, movements } = useData()
  const { settlements } = useSettlements()
  const [params, setParams] = useSearchParams()
  const { key, state } = useLocation()
  const search = state as DocumentSearch | null
  const arrivedBy = useNavigationType()
  const documents = useMemo(
    () =>
      allDocuments(
        receipts,
        issueBatches,
        counts,
        supplierReturns(movements),
        loans(movements),
        settlementsOnReceipts(receipts, settlements),
      ),
    [receipts, issueBatches, counts, movements, settlements],
  )
  const records = useMemo(() => ledgerRecords(movements, items), [movements, items])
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
      records={records}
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
