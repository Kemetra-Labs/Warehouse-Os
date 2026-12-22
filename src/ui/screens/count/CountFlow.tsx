import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../../../app/AuthProvider'
import { useData } from '../../../data/DataProvider'
import { getDeviceId } from '../../../data/deviceId'
import { postCount, saveCountDraft } from '../../../data/repos/counts'
import { deleteDraftDoc } from '../../../data/repos/entries'
import { useLedger } from '../../../data/useLedger'
import {
  hasNews,
  mergeCounts,
  newCountDraft,
  scopeLabel,
  setCount,
  setCountReason,
  type CountDraft,
} from '../../../domain/count'
import { cairoToday } from '../../../domain/dates'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import { Glyph } from '../../components/Glyph'
import { useDraftAutosave, type AutosaveAdapter } from '../useDraftAutosave'
import styles from './Count.module.css'
import { CountEntry } from './CountEntry'
import { CountRecord } from './CountRecord'
import { CountReview } from './CountReview'
import { scopeRows } from './scope'

const COUNT_AUTOSAVE: AutosaveAdapter<CountDraft> = {
  save: saveCountDraft,
  isBlank: (d) => d.lines.length === 0,
}

interface EditorProps {
  readonly id: string
  /** What the store holds of this count; null until something is counted. */
  readonly stored: CountDraft | null
  readonly scope: string
}

/**
 * An open count. What was typed here is kept apart from what the store holds and the two are
 * merged item by item, so a phone and a laptop can count two shelves of the same count.
 */
function CountEditor({ id, stored, scope }: EditorProps) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { state } = useAuth()
  const { outbox } = useData()
  const ledger = useLedger()
  const [own, setOwn] = useState<CountDraft>(() => stored ?? newCountDraft(scope, cairoToday()))
  const [deleting, setDeleting] = useState(false)
  const autosave = useDraftAutosave(id, true, COUNT_AUTOSAVE)
  const draft = useMemo(() => (stored ? mergeCounts(stored, own) : own), [stored, own])
  const rows = useMemo(() => scopeRows(ledger.rows, draft.scope), [ledger.rows, draft.scope])
  const balanceOf = (code: string): number => ledger.byCode.get(code)?.balance ?? 0

  const { schedule } = autosave
  useEffect(() => {
    if (stored ? hasNews(stored, draft) : draft.lines.length > 0) schedule(draft)
  }, [stored, draft, schedule])

  const review = params.get('step') === 'review' && draft.lines.length > 0
  // Each step starts at its top, and a screen reader hears its title.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    title.current?.focus({ preventScroll: true })
  }, [review])
  const go = (step: 'review' | 'count'): void => {
    const next = new URLSearchParams(params)
    if (step === 'review') next.set('step', step)
    else next.delete('step')
    setParams(next)
  }
  const post = async (): Promise<string | null> => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    autosave.pause()
    try {
      const author = { uid: state.user.uid, deviceId: getDeviceId() }
      const result = await postCount({ id, draft, ...author }, outbox)
      if (result.ok) return null
      autosave.resume()
      return result.message
    } catch (err) {
      autosave.resume()
      throw err
    }
  }
  const remove = (): void => {
    autosave.pause()
    // Offline the delete waits in the queue like any write; a refusal shows in the sync pill.
    deleteDraftDoc(id).catch(() => undefined)
    void navigate('/count', { replace: true })
  }

  return (
    <section data-column="work" className={styles.screen} aria-labelledby="count-title">
      <header className={styles.bar}>
        <div>
          <span className={styles.kicker}>{scopeLabel(draft.scope)}</span>
          <h1 id="count-title" ref={title} tabIndex={-1} className={styles.title}>
            {review ? 'مراجعة الجرد' : 'الجرد'}
          </h1>
        </div>
        <button type="button" className={styles.exit} onClick={() => void navigate('/count')}>
          <Glyph kind="cross" />
          <span>خروج</span>
        </button>
      </header>
      {review ? (
        <CountReview
          draft={draft}
          rows={rows}
          balanceOf={balanceOf}
          onReason={(code, reason) => setOwn(setCountReason(draft, code, reason))}
          onBack={() => go('count')}
          onPost={post}
        />
      ) : (
        <CountEntry
          draft={draft}
          rows={rows}
          onCount={(code, qty) =>
            setOwn(
              setCount(draft, code, qty, {
                bookQty: balanceOf(code),
                priceMinor: ledger.byCode.get(code)?.item.priceMinor ?? 0,
                nowMs: Date.now(),
              }),
            )
          }
          onReview={() => go('review')}
          onDelete={() => setDeleting(true)}
        />
      )}
      <BottomSheet open={deleting} title="امسح الجرد ده؟" onClose={() => setDeleting(false)}>
        <div className={styles.confirm}>
          <p>كل اللي اتعدّ في الجرد ده هيتمسح. الأرصدة مش هتتغير.</p>
          <Button variant="danger" onClick={remove}>
            أيوه، امسحه
          </Button>
          <Button onClick={() => setDeleting(false)}>لأ، سيبه</Button>
        </div>
      </BottomSheet>
    </section>
  )
}

/** `/count/:id`: an open count, or the record of a posted one. `?scope=` starts a new one. */
export default function CountFlow() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const { counts, issueBatchesLoaded } = useData()
  const row = counts.find((c) => c.id === id)
  const scope = params.get('scope')
  // Entries and drafts load together: the same flag says both have answered.
  if (!row && !issueBatchesLoaded) return <p className={styles.note}>جاري التحميل...</p>
  if (row && row.status !== 'draft') return <CountRecord count={row} />
  if (!row && scope === null) {
    return (
      <p className={styles.notice} role="alert">
        الجرد ده مش موجود على الجهاز ده. لو لسه متعملش عليه مزامنة، استنى النت وجرّب تاني.
      </p>
    )
  }
  return <CountEditor key={id} id={id} stored={row ?? null} scope={scope ?? ''} />
}
