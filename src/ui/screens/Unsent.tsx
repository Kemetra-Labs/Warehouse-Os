import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../../app/AuthProvider'
import { useData } from '../../data/DataProvider'
import { isOpenEntry, type OutboxEntry } from '../../data/outbox'
import { explainRefusal, refusedTogether, strayReturns } from '../../data/refused'
import type { InvalidDoc } from '../../data/repos/shared'
import {
  deleteRefusedDraft,
  draftFromRefused,
  dropRefused,
  retryOutboxEntry,
} from '../../data/repos/unsent'
import { syncStore, useSyncState } from '../../data/sync'
import { describeUnsent, sortUnsent, type UnsentView } from '../../data/unsent'
import { useItemClashCount } from '../../data/useItemClashCount'
import { useOutboxEntries } from '../../data/useOutboxEntries'
import { cairoToday } from '../../domain/dates'
import { Bdi } from '../components/Bdi'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { saveUnsentExport } from './saveUnsentExport'
import { itemLabel } from '../../domain/itemLabel'
import styles from './Unsent.module.css'
import { usePageBar } from '../components/PageBar'
import { ItemClashes } from './ItemClashes'
import { UnsentCard } from './UnsentCard'

const UNREADABLE = 'المستند ده بياناته تالفة وما ينفعش يتبعت تاني. صدّره لإكسيل.'
const WRITES_REFUSED =
  'السيرفر رفض تعديل (مسودة أو صنف أو صورة أو طلب أو إعدادات) واتشال من الجهاز. افتح الشاشة وراجع آخر تعديلاتك وأعدها لو ناقصة.'
const EDITS_WAITING =
  'مفيش مستندات متعلّقة، بس فيه تعديلات (مسودات أو أصناف أو صور أو طلبات أو إعدادات) مستنية النت. هتتبعت لوحدها أول ما يرجع.'
const NOT_SAVED = 'ما قدرناش نحفظ ده على الجهاز. جرّب تاني.'
const NOT_KNOWN =
  'مش عارفين السيرفر سجّل المستند ده ولا لأ، فمينفعش يتلغي دلوقتي. وصّل النت وجرّب تاني.'
const EXPORT_FAILED = 'ما قدرناش نجهّز ملف الإكسيل. جرّب تاني.'

type Notes = Readonly<Record<string, string>>

function withNote(notes: Notes, id: string, text: string | null): Notes {
  const rest = Object.fromEntries(Object.entries(notes).filter(([key]) => key !== id))
  return text === null ? rest : { ...rest, [id]: text }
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

interface DropProps {
  /** The refused entry, with the other refused lines of its permit. */
  readonly rows: readonly OutboxEntry[]
  readonly keepsDraft: boolean
  /** Returns the store has of a batch it never took. */
  readonly strays: number
  readonly onDrop: () => void
  readonly onClose: () => void
}

function DropSheet({ rows, keepsDraft, strays, onDrop, onClose }: DropProps) {
  return (
    <BottomSheet open={rows.length > 0} title="تلغي المستند ده؟" onClose={onClose}>
      <div className={styles.confirm}>
        <p>مش هيتبعت ومش هيتحسب في الأرصدة. بياناته هتفضل محفوظة هنا، وتقدر ترجّعه.</p>
        {rows.length > 1 ? (
          <p>الإذن ده اترفض منه {rows.length} سطور، وهيتلغوا كلهم مع بعض.</p>
        ) : null}
        {keepsDraft ? (
          <p>
            المسودة بتاعته مختلفة عنه، فهتفضل زي ما هي في المستندات. امسحها من هناك لو مش عايزها.
          </p>
        ) : null}
        {strays > 0 ? (
          <p className={styles.reason}>
            فيه مرتجع من الدفعة دي متسجّل على السيرفر ({strays} حركة). لو لغيتها الرصيد هيزيد من غير
            صرف، فسجّل تسوية بالفرق.
          </p>
        ) : null}
        <Button variant="danger" onClick={onDrop}>
          أيوه، الغيه
        </Button>
        <Button onClick={onClose}>لأ، سيبه</Button>
      </div>
    </BottomSheet>
  )
}

interface PickProps {
  readonly open: boolean
  readonly onDraft: () => void
  readonly onRefused: () => void
  readonly onClose: () => void
}

/** The draft and the refused document differ, and only the storekeeper knows which one is right. */
function PickSheet({ open, onDraft, onRefused, onClose }: PickProps) {
  return (
    <BottomSheet open={open} title="تكمّل من أنهي نسخة؟" onClose={onClose}>
      <div className={styles.confirm}>
        <p>المسودة اللي في المستندات مختلفة عن المستند اللي اترفض.</p>
        <Button variant="primary" onClick={onDraft}>
          المسودة اللي في المستندات
        </Button>
        <Button onClick={onRefused}>المستند اللي اترفض (ياخد مكان المسودة)</Button>
      </div>
    </BottomSheet>
  )
}

/** The documents the server has not accepted yet: nothing here is ever discarded (R12). */
export default function Unsent() {
  usePageBar('المستندات اللي ما اتبعتتش')
  const { outbox, items, movements, stored, issueBatchesLoaded, invalidDocs } = useData()
  const { state } = useAuth()
  const navigate = useNavigate()
  const { entries, loaded } = useOutboxEntries(outbox)
  const [notes, setNotes] = useState<Notes>({})
  const [exportError, setExportError] = useState(false)
  const [dropping, setDropping] = useState<string | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  useSyncState() // re-render when a refused write is reported or dismissed, or writes wait
  const refused = syncStore.rejectedCount()
  const waiting = syncStore.pendingCount() > 0
  const clashes = useItemClashCount()

  const views = useMemo(() => {
    const names = new Map(items.map((i) => [i.code, itemLabel(i)]))
    return sortUnsent(entries.map((e) => describeUnsent(e, (code) => names.get(code) ?? code)))
  }, [entries, items])

  const firstFailed = views.find((v) => v.status === 'failed')?.id
  const uid = state.status === 'signedIn' ? state.user.uid : null
  // Until the drafts have answered, what can be done with a document is not known.
  const refusals = useMemo(() => {
    const store = { uid, entries: stored.entries, drafts: stored.drafts }
    const refused = issueBatchesLoaded ? entries.filter((e) => e.status === 'failed') : []
    return new Map(refused.map((e) => [e.id, explainRefusal(e, store)]))
  }, [entries, stored, uid, issueBatchesLoaded])

  const say = (id: string, text: string | null): void =>
    setNotes((prev) => withNote(prev, id, text))
  const sendAgain = (entry: OutboxEntry): void => {
    say(entry.id, null)
    retryOutboxEntry(entry, outbox)
      .then((result) => {
        if (!result.ok) say(entry.id, UNREADABLE)
      })
      .catch(() => say(entry.id, NOT_SAVED))
  }
  const retry = (id: string): void => refusedTogether(entries, id).forEach(sendAgain)

  const fix = (id: string): void => {
    const row = entries.find((e) => e.id === id)
    const how = refusals.get(id)?.fix
    if (!row || !how) return
    const mixed = how.kind === 'draft' && how.draft === 'edited' && !how.path.startsWith('/count')
    if (mixed) return setPicking(id)
    if (how.kind === 'draft' && how.draft === 'none') draftFromRefused(row)
    void navigate(how.path)
  }
  const pick = (useRefused: boolean): void => {
    const row = entries.find((e) => e.id === picking)
    const path = refusals.get(picking ?? '')?.fix?.path
    setPicking(null)
    if (!row || !path) return
    if (useRefused) draftFromRefused(row)
    void navigate(path)
  }

  const dropRows = dropping === null ? [] : refusedTogether(entries, dropping)
  const dropFix = refusals.get(dropping ?? '')?.fix
  const dropDraft = dropFix?.kind === 'draft' ? dropFix.draft : 'none'
  const drop = (): void => {
    const id = dropping
    if (id === null) return
    setDropping(null)
    say(id, null)
    const unsure = dropRows.some((r) => refusals.get(r.id)?.cause === 'unsure')
    dropRefused(dropRows, unsure, outbox)
      .then((result) => {
        if (result === 'unknown') say(id, NOT_KNOWN)
        if (result !== 'dropped') return
        // Only once the outbox holds it as dropped, and only what it holds the same content of.
        if (dropFix?.kind === 'draft' && dropDraft !== 'edited') deleteRefusedDraft(id)
      })
      .catch(() => say(id, NOT_SAVED))
  }
  const restore = (id: string): void => {
    outbox.restore(id).catch(() => say(id, NOT_SAVED))
  }

  const reviewed = (id: string): void => {
    outbox.markReviewed(id).catch(() => undefined) // It stays failed, with the button.
  }

  const open = views.filter(isOpenEntry)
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
      <ItemClashes />
      <UnreadableDocs docs={invalidDocs} />
      {loaded && open.length === 0 && waiting ? (
        <p className={styles.muted} role="status">
          {EDITS_WAITING}
        </p>
      ) : null}
      {loaded && open.length === 0 && invalidDocs.length === 0 && clashes === 0 && !waiting ? (
        <p className={styles.ok} role="status">
          {views.length === 0
            ? 'مفيش حاجة متعلّقة. كل المستندات اتبعتت.'
            : 'مفيش حاجة متعلّقة. المستندات اللي تحت راجعتها أو لغيتها وما اتبعتتش.'}
        </p>
      ) : null}
      <ul className={styles.list} aria-label="المستندات اللي ما اتبعتتش">
        {views.map((v) => (
          <li key={v.id}>
            <UnsentCard
              primary={v.id === firstFailed}
              view={v}
              refusal={refusals.get(v.id) ?? null}
              landed={stored.entries.some((e) => e.id === v.id)}
              note={notes[v.id] ?? null}
              onRetry={() => retry(v.id)}
              onFix={() => fix(v.id)}
              onDrop={() => setDropping(v.id)}
              onRestore={() => restore(v.id)}
              onReviewed={() => reviewed(v.id)}
              onExport={() => download([v])}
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
      <DropSheet
        rows={dropRows}
        keepsDraft={dropDraft === 'edited'}
        strays={dropping === null ? 0 : strayReturns(dropping, movements)}
        onDrop={drop}
        onClose={() => setDropping(null)}
      />
      <PickSheet
        open={picking !== null}
        onDraft={() => pick(false)}
        onRefused={() => pick(true)}
        onClose={() => setPicking(null)}
      />
    </section>
  )
}
