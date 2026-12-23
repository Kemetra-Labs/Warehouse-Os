import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../../../app/AuthProvider'
import { useData } from '../../../data/DataProvider'
import { getDeviceId } from '../../../data/deviceId'
import { postCount, saveCountDraft, type CountSave } from '../../../data/repos/counts'
import { getHeldCounts } from '../../../data/heldCounts'
import { deleteDraftDoc } from '../../../data/repos/entries'
import { useLedger } from '../../../data/useLedger'
import {
  bookMark,
  mergeCounts,
  newCountDraft,
  newLines,
  scopeLabel,
  setCount,
  setCountReason,
  type CountDraft,
} from '../../../domain/count'
import { checkCount, type CountAnswer } from '../../../domain/countCheck'
import { cairoToday } from '../../../domain/dates'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import { TaskBar } from '../../components/TaskBar'
import { useDraftAutosave, type AutosaveAdapter } from '../useDraftAutosave'
import styles from './Count.module.css'
import { CountEntry } from './CountEntry'
import { CountRecord } from './CountRecord'
import { CountReview } from './CountReview'
import { HeldCounts } from './HeldCounts'
import { scopeRows } from './scope'

const STEPS = ['العدّ', 'المراجعة']

const COUNT_AUTOSAVE: AutosaveAdapter<CountSave> = {
  save: saveCountDraft,
  isBlank: (d) => d.lines.length === 0,
}

/** The bottom bar is hidden on a count, so this has its own way back. */
function Missing({ id }: { readonly id: string }) {
  return (
    <section data-column="work" className={styles.screen}>
      <p className={styles.notice} role="alert">
        الجرد ده مش مفتوح على الجهاز ده. ممكن يكون اتمسح من جهاز تاني، أو لسه ما اتعملّوش مزامنة.
      </p>
      <HeldCounts only={id} />
      <Link to="/count" className={styles.link}>
        ارجع للجرد
      </Link>
    </section>
  )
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
  const { outbox, movements, receipts, issueBatches } = useData()
  const ledger = useLedger()
  const [own, setOwn] = useState<CountDraft>(() => {
    if (!stored) return newCountDraft(scope, cairoToday())
    // What was typed here just before the app closed may not have been saved.
    const held = getHeldCounts().getState()[id]
    return held ? mergeCounts(stored, held) : stored
  })
  const [deleting, setDeleting] = useState(false)
  const autosave = useDraftAutosave(id, true, COUNT_AUTOSAVE)
  const draft = useMemo(() => (stored ? mergeCounts(stored, own) : own), [stored, own])
  const rows = useMemo(() => scopeRows(ledger.rows, draft.scope), [ledger.rows, draft.scope])
  const balanceOf = (code: string): number => ledger.byCode.get(code)?.balance ?? 0

  // Deleted on the other device, or posted there: what is held here must not bring it back.
  const [seen, setSeen] = useState(stored !== null)
  if (stored && !seen) setSeen(true)
  const gone = seen && !stored
  const [posted, setPosted] = useState(false)

  const { schedule, pause, resume } = autosave
  const save = useCallback((): void => {
    const lines = newLines(stored, draft)
    if (gone || posted || lines.length === 0) return
    getHeldCounts().hold(id, { ...draft, lines })
    schedule({ ...draft, lines, isOpen: stored !== null })
  }, [id, stored, draft, gone, posted, schedule])
  useEffect(save, [save])
  // Counted or cleared later on the other device: what is held here is no longer the last word.
  useEffect(() => getHeldCounts().follow(id, stored?.lines ?? []), [id, stored])
  useEffect(() => {
    if (!gone) return
    pause()
    return resume
  }, [gone, pause, resume])

  const [answers, setAnswers] = useState<ReadonlyMap<string, CountAnswer>>(new Map())
  const checked = useMemo(
    () => checkCount(draft.lines, movements, answers),
    [draft.lines, movements, answers],
  )
  const isOpen = (d: { readonly status: string }): boolean => d.status === 'draft'
  const openDocs = receipts.filter(isOpen).length + issueBatches.filter(isOpen).length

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
  const count = (code: string, qty: number | null): void =>
    setOwn(
      setCount(draft, code, qty, {
        bookQty: balanceOf(code),
        ...bookMark(movements.filter((m) => m.itemCode === code)),
        priceMinor: ledger.byCode.get(code)?.item.priceMinor ?? 0,
        nowMs: Date.now(),
      }),
    )
  const post = async (): Promise<string | null> => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    const keepEditing = (): void => {
      resume()
      save()
    }
    pause()
    try {
      const author = { uid: state.user.uid, deviceId: getDeviceId() }
      const result = await postCount(
        { id, draft: { ...draft, lines: checked.map((c) => c.line) }, ...author },
        outbox,
      )
      if (result.ok) {
        setPosted(true)
        // Refused (the other device posted it first), the lines stay held and are offered.
        void result.committed.then((outcome) => {
          if (outcome === 'acked' || outcome === 'cleared') getHeldCounts().discard(id)
        })
        return null
      }
      keepEditing()
      return result.message
    } catch (err) {
      keepEditing()
      throw err
    }
  }
  const remove = (): void => {
    pause()
    getHeldCounts().discard(id)
    // Offline the delete waits in the queue like any write; a refusal shows in the sync pill.
    deleteDraftDoc(id).catch(() => undefined)
    void navigate('/count', { replace: true })
  }

  if (gone && !posted) return <Missing id={id} />

  const bar = (docked?: ReactNode): ReactNode => (
    <TaskBar
      titleId="count-title"
      title={review ? 'مراجعة الجرد' : 'الجرد'}
      titleRef={title}
      sub={scopeLabel(draft.scope)}
      steps={STEPS}
      stepsLabel="خطوات الجرد"
      step={review ? 1 : 0}
      saved={draft.lines.length > 0}
      onExit={() => void navigate('/count')}
    >
      {docked}
    </TaskBar>
  )

  return (
    <section data-column="work" className={styles.screen} aria-labelledby="count-title">
      {review ? (
        <>
          {bar()}
          <CountReview
            checked={checked}
            rows={rows}
            openDocs={openDocs}
            onAnswer={(key, answer) => setAnswers(new Map(answers).set(key, answer))}
            onReason={(code, reason) => setOwn(setCountReason(draft, code, reason))}
            onRecount={count}
            onBack={() => go('count')}
            onPost={post}
          />
        </>
      ) : (
        <CountEntry
          bar={bar}
          draft={draft}
          rows={rows}
          onCount={count}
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
  // The editor stays when its draft goes, so what it still holds is dropped and not saved again.
  const [openId, setOpenId] = useState<string | null>(null)
  if (row?.status === 'draft' && openId !== id) setOpenId(id)
  // Held, and not a count: it was refused or deleted, and is offered, not opened as it was.
  const wasHeld = useMemo(() => id in getHeldCounts().getState(), [id])
  // Entries and drafts load together: the same flag says both have answered.
  if (!row && !issueBatchesLoaded) return <p className={styles.note}>جاري التحميل...</p>
  if (row && row.status !== 'draft') {
    return (
      <>
        <HeldCounts only={id} />
        <CountRecord count={row} />
      </>
    )
  }
  if (!row && (scope === null || wasHeld) && openId !== id) return <Missing id={id} />
  return <CountEditor key={id} id={id} stored={row ?? null} scope={scope ?? ''} />
}
