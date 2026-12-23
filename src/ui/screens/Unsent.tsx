import { useMemo, useState } from 'react'
import { useData } from '../../data/DataProvider'
import type { InvalidDoc } from '../../data/repos/shared'
import { retryOutboxEntry } from '../../data/repos/unsent'
import { syncStore, useSyncState } from '../../data/sync'
import { describeUnsent, sortUnsent, type UnsentView } from '../../data/unsent'
import { useOutboxEntries } from '../../data/useOutboxEntries'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { saveUnsentExport } from './saveUnsentExport'
import { itemLabel } from '../../domain/itemLabel'
import styles from './Unsent.module.css'
import { usePageBar } from '../components/PageBar'

const REJECTED = 'السيرفر رفض المستند ده. كل بياناته محفوظة هنا.'
const CONFLICT =
  'المستند ده اتعتمد من جهاز تاني بأرقام مختلفة. اللي على السيرفر هو المحسوب، واللي هنا ما اتحسبش. راجع الفرق، ولو محتاج سجّل تسوية.'
const REVIEWED = 'راجعته قبل كده. ما اتحسبش في الأرصدة، وبياناته محفوظة هنا للرجوع ليها.'
const WAITING = 'مستنية النت. هتتبعت لوحدها أول ما يرجع.'
const UNREADABLE = 'المستند ده بياناته تالفة وما ينفعش يتبعت تاني. صدّره لإكسيل.'
const WRITES_REFUSED =
  'السيرفر رفض تعديل (مسودة أو صنف أو صورة أو طلب أو إعدادات) واتشال من الجهاز. افتح الشاشة وراجع آخر تعديلاتك وأعدها لو ناقصة.'
const EDITS_WAITING =
  'مفيش مستندات متعلّقة، بس فيه تعديلات (مسودات أو أصناف أو صور أو طلبات أو إعدادات) مستنية النت. هتتبعت لوحدها أول ما يرجع.'
const EXPORT_FAILED = 'ما قدرناش نجهّز ملف الإكسيل. جرّب تاني.'

type Notes = Readonly<Record<string, string>>

function withNote(notes: Notes, id: string, text: string | null): Notes {
  const rest = Object.fromEntries(Object.entries(notes).filter(([key]) => key !== id))
  return text === null ? rest : { ...rest, [id]: text }
}

function Lines({ view }: { readonly view: UnsentView }) {
  if (view.lines.length === 0) return <p className={styles.empty}>مفيش حركات مقروءة في المستند.</p>
  return (
    <table className={styles.lines}>
      <caption className={styles.hidden}>حركات المستند</caption>
      <thead>
        <tr>
          <th scope="col">الصنف</th>
          <th scope="col">الكمية</th>
          <th scope="col">السعر</th>
        </tr>
      </thead>
      <tbody>
        {view.lines.map((l, i) => (
          <tr key={`${l.itemCode}-${i}`}>
            <td>
              {l.name !== l.itemCode ? `${l.name} · ` : ''}
              <Bdi>{l.itemCode}</Bdi>
              {l.batchNo ? (
                <small>
                  {' '}
                  تشغيلة <Bdi>{l.batchNo}</Bdi>
                </small>
              ) : null}
            </td>
            <td>
              <Bdi>{l.qty}</Bdi>
            </td>
            <td>
              <Bdi>{formatMoney(l.priceMinor)}</Bdi>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export interface CardProps {
  /** The first refused document: its retry is the screen's one reversed button. */
  readonly primary: boolean
  readonly view: UnsentView
  readonly note: string | null
  readonly onRetry: (id: string) => void
  readonly onReviewed: (id: string) => void
  readonly onExport: (view: UnsentView) => void
}

const CHIPS: Readonly<Record<UnsentView['status'], { label: string; glyph: string }>> = {
  failed: { label: 'فشل الإرسال', glyph: 'M3 3l6 6M9 3l-6 6' },
  pending: { label: 'مستنية النت', glyph: 'M6 3v3.5l2 1.5' },
  reviewed: { label: 'اتراجع', glyph: 'M2.5 6.5l2.5 2.5 4.5-5.5' },
}

function messageOf(view: UnsentView): string {
  if (view.status === 'pending') return WAITING
  if (view.status === 'reviewed') return REVIEWED
  return view.conflict ? CONFLICT : REJECTED
}

export function Card({ primary, view, note, onRetry, onReviewed, onExport }: CardProps) {
  const failed = view.status === 'failed'
  return (
    <article
      className={`${styles.card} ${failed ? styles.failed : ''}`}
      data-status={view.status}
      aria-label={`${view.title} ${view.subtitle}`}
    >
      <header className={styles.head}>
        <div>
          <h2 className={styles.name}>{view.title}</h2>
          <p className={styles.meta}>
            {view.subtitle}
            {view.businessDate ? ` · ${formatDay(view.businessDate)}` : ''}
          </p>
        </div>
        <span className={styles.chip}>
          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
            <path d={CHIPS[view.status].glyph} />
          </svg>
          {CHIPS[view.status].label}
        </span>
      </header>
      <p className={failed ? styles.reason : styles.muted}>{messageOf(view)}</p>
      {note ? (
        <p className={styles.reason} role="alert">
          {note}
        </p>
      ) : null}
      <details className={styles.details}>
        <summary>التفاصيل ({view.lines.length} حركة)</summary>
        {view.error ? (
          <p className={styles.error}>
            <Bdi>{view.error}</Bdi>
          </p>
        ) : null}
        <Lines view={view} />
      </details>
      <div className={styles.actions}>
        {failed && !view.conflict ? (
          <Button variant={primary ? 'primary' : 'secondary'} onClick={() => onRetry(view.id)}>
            إعادة المحاولة
          </Button>
        ) : null}
        {failed && view.conflict ? (
          <Button variant={primary ? 'primary' : 'secondary'} onClick={() => onReviewed(view.id)}>
            تمام، راجعت
          </Button>
        ) : null}
        <Button onClick={() => onExport(view)}>تصدير لإكسيل</Button>
      </div>
    </article>
  )
}

/** Plain names for the collections a stored document can come from. */
const COLLECTIONS: Readonly<Record<string, string>> = {
  items: 'الأصناف',
  entries: 'المستندات المعتمدة',
  drafts: 'المسودات',
  settings: 'الإعدادات',
}

/**
 * Stored documents the app could not read. They stay on the server untouched; listing them is
 * how they are never dropped silently.
 */
export function UnreadableDocs({ docs }: { readonly docs: readonly InvalidDoc[] }) {
  if (docs.length === 0) return null
  return (
    <section className={styles.unreadable} aria-labelledby="unreadable-title">
      <h2 id="unreadable-title" className={styles.name}>
        مستندات متخزنة ما قدرناش نقراها ({docs.length})
      </h2>
      <p className={styles.muted}>
        دي على السيرفر زي ما هي ومحدش مسحها، بس الأبلكيشن مش فاهم بياناتها. ابعت الكود والرسالة للي
        بيظبط الأبلكيشن.
      </p>
      <ul className={styles.list} aria-label="المستندات اللي ما اتقرتش">
        {docs.map((d) => (
          <li key={`${d.collection}/${d.id}`} className={styles.invalid}>
            <p className={styles.meta}>
              {COLLECTIONS[d.collection] ?? d.collection} · <Bdi>{d.id}</Bdi>
            </p>
            <p className={styles.error}>
              <Bdi>{d.message}</Bdi>
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The documents the server has not accepted yet: nothing here is ever discarded (R12). */
export default function Unsent() {
  usePageBar('المستندات اللي ما اتبعتتش')
  const { outbox, items, invalidDocs } = useData()
  const { entries, loaded } = useOutboxEntries(outbox)
  const [notes, setNotes] = useState<Notes>({})
  const [exportError, setExportError] = useState(false)
  useSyncState() // re-render when a refused write is reported or dismissed, or writes wait
  const refused = syncStore.rejectedCount()
  const waiting = syncStore.pendingCount() > 0

  const views = useMemo(() => {
    const names = new Map(items.map((i) => [i.code, itemLabel(i)]))
    return sortUnsent(entries.map((e) => describeUnsent(e, (code) => names.get(code) ?? code)))
  }, [entries, items])

  const firstFailed = views.find((v) => v.status === 'failed')?.id
  const retry = (id: string): void => {
    const entry = entries.find((e) => e.id === id)
    if (!entry) return
    const unreadable = (): void => setNotes((prev) => withNote(prev, id, UNREADABLE))
    setNotes((prev) => withNote(prev, id, null))
    retryOutboxEntry(entry, outbox)
      .then((result) => {
        if (!result.ok) unreadable()
      })
      .catch(unreadable)
  }

  const reviewed = (id: string): void => {
    outbox.markReviewed(id).catch(() => undefined) // It stays failed, with the button.
  }

  const open = views.filter((v) => v.status !== 'reviewed')
  const download = (picked: readonly UnsentView[]): void => {
    setExportError(false)
    saveUnsentExport(picked, cairoToday()).catch(() => setExportError(true))
  }

  return (
    <section data-column="work" className={styles.screen} aria-labelledby="unsent-title">
      <h1 data-page-title id="unsent-title" className={styles.title}>
        المستندات اللي ما اتبعتتش
      </h1>
      <p className={styles.note}>
        المستندات اللي اتعتمدت على الجهاز ده ولسه السيرفر ما قبلهاش. بياناتها محفوظة هنا ومفيش حاجة
        بتتمسح لوحدها.
      </p>
      {refused > 0 ? (
        <div role="alert">
          <p className={styles.reason}>{WRITES_REFUSED}</p>
          <Button onClick={() => syncStore.clearRejected()}>تمام، راجعت</Button>
        </div>
      ) : null}
      {/* Unreadable stored documents are a problem too: they come first, and "all sent" waits. */}
      <UnreadableDocs docs={invalidDocs} />
      {loaded && open.length === 0 && waiting ? (
        <p className={styles.muted} role="status">
          {EDITS_WAITING}
        </p>
      ) : null}
      {loaded && open.length === 0 && invalidDocs.length === 0 && !waiting ? (
        <p className={styles.ok} role="status">
          {views.length === 0
            ? 'مفيش حاجة متعلّقة. كل المستندات اتبعتت.'
            : 'مفيش حاجة متعلّقة. المستندات اللي تحت راجعتها وما اتبعتتش.'}
        </p>
      ) : null}
      <ul className={styles.list} aria-label="المستندات اللي ما اتبعتتش">
        {views.map((v) => (
          <li key={v.id}>
            <Card
              primary={v.id === firstFailed}
              view={v}
              note={notes[v.id] ?? null}
              onRetry={retry}
              onReviewed={reviewed}
              onExport={(picked) => download([picked])}
            />
          </li>
        ))}
      </ul>
      {exportError ? (
        <p className={styles.reason} role="alert">
          {EXPORT_FAILED}
        </p>
      ) : null}
      {views.length > 1 ? <Button onClick={() => download(views)}>تصدير الكل لإكسيل</Button> : null}
    </section>
  )
}
