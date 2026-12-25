import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useLeave } from './useLeave'
import { useAuth } from '../../app/AuthProvider'
import { useData } from '../../data/DataProvider'
import { useKits } from '../../data/KitsProvider'
import type { CancelAttempt } from '../../data/posting'
import { deleteDraftDoc } from '../../data/repos/entries'
import { getDeviceId } from '../../data/deviceId'
import type { IssuePostResult } from '../../data/posting'
import {
  cancelIssueDoc,
  postIssueBatch,
  saveIssueDraft,
  startIssueDraft,
} from '../../data/repos/issues'
import { deleteKit, saveKit } from '../../data/repos/kits'
import { cachedStock } from '../../data/stockView'
import { useLedger } from '../../data/useLedger'
import { correctedIssue } from '../../domain/correctedCopy'
import { cairoToday } from '../../domain/dates'
import type { IssueDraft } from '../../domain/issue'
import { isBlankIssueDraft, permitsServedBefore } from '../../domain/issueEdit'
import { hasDuplicateNumber } from '../../domain/issueNumbers'
import { downloadIssuePrint } from './exportActions'
import { Issue } from './Issue'
import { SignedPapers } from '../components/SignedPapers'
import { IssueReturn } from './IssueReturn'
import { recentNames } from '../../domain/recentNames'
import { useDeletedElsewhere } from './useDeletedElsewhere'
import { useDocId } from './useDocId'
import { useDraftAutosave, type AutosaveAdapter } from './useDraftAutosave'
import { issueDraftOf, useIssueLoad, type SealedBatch } from './useIssueLoad'
import { IssuePaper, issuePaperReady } from './PermitPaper'
import styles from './Issue.module.css'

const NOT_LOADED: CancelAttempt = {
  ok: false,
  problem: { code: 'incomplete', message: 'الدفعة لسه بتتحمّل. استنى لحظة وجرّب تاني.' },
}

const NOT_LOADED_PRINT = 'الدفعة لسه بتتحمّل. استنى لحظة وجرّب تاني.'

const ISSUE_AUTOSAVE: AutosaveAdapter<IssueDraft> = {
  save: saveIssueDraft,
  isBlank: isBlankIssueDraft,
}

interface EditorProps {
  readonly id: string
  readonly initial: IssueDraft
  readonly sealed: SealedBatch | null
  readonly isNew: boolean
}

/** Holds the draft while it is edited and posts it through the outbox. */
function IssueEditor({ id, initial, sealed, isNew }: EditorProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const { state } = useAuth()
  const { items, outbox, issueBatches, issueBatchesLoaded, movements } = useData()
  const ledger = useLedger()
  const { kits, loaded: kitsLoaded, denied } = useKits()
  const stock = useMemo(() => cachedStock(ledger), [ledger])
  const [draft, setDraft] = useState(initial)
  const { id: addressed } = useParams()
  // Once saved, a new batch has an address of its own: a reload opens it, not a blank one.
  const autosave = useDraftAutosave(id, isNew, ISSUE_AUTOSAVE, () => {
    if (addressed !== undefined) return
    const state: unknown = location.state
    void navigate(`/issue/${id}${location.search}`, { replace: true, state })
  })
  const leave = useLeave(sealed !== null)

  const reps = useMemo(() => recentNames(issueBatches.map((b) => b.rep)), [issueBatches])

  const update = (next: IssueDraft): void => {
    setDraft(next)
    autosave.schedule(next)
  }

  const post = async (batch: IssueDraft): Promise<IssuePostResult> => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    autosave.pause()
    try {
      const result = await postIssueBatch(
        { id, draft: batch, items, stock, uid: state.user.uid, deviceId: getDeviceId() },
        outbox,
      )
      if (!result.ok) autosave.resume()
      return result
    } catch (err) {
      autosave.resume()
      throw err
    }
  }

  const cancel = (reason: string): Promise<CancelAttempt> => {
    if (state.status !== 'signedIn') return Promise.reject(new Error('not signed in'))
    const batch = issueBatches.find((b) => b.id === id)
    if (!batch) return Promise.resolve(NOT_LOADED)
    return cancelIssueDoc(
      batch,
      { reason, movements, uid: state.user.uid, deviceId: getDeviceId() },
      outbox,
    )
  }

  const remove = (): void => {
    autosave.pause()
    // Offline the delete waits in the queue like any write; a refusal shows in the sync pill.
    deleteDraftDoc(id).catch(() => undefined)
    void navigate('/', { replace: true })
  }

  const held = issueBatches.some((b) => b.id === id)
  const gone = useDeletedElsewhere(held, autosave)

  const posted = issueBatches.find((b) => b.id === id && b.status !== 'draft')
  /** A new draft with what this cancelled batch had, opened to be corrected. It copies the record, not
      what this screen loaded: another device may have posted other lines under the same draft. */
  const correct = (): void => {
    if (!posted) return
    const copyId = crypto.randomUUID()
    const blank = startIssueDraft(issueBatches)
    const copy = correctedIssue(issueDraftOf(posted), blank, items, stock)
    // Queued locally at once, so the page it opens finds it even offline.
    saveIssueDraft(copyId, copy).catch(() => undefined)
    void navigate(`/issue/${copyId}`)
  }

  const print = (): Promise<void> => {
    const batch = issueBatches.find((b) => b.id === id)
    if (!batch) return Promise.reject(new Error(NOT_LOADED_PRINT))
    return downloadIssuePrint({ batch, items, movements })
  }

  if (gone && !sealed) {
    return (
      <p className={styles.warning} role="alert">
        المسودة دي اتمسحت من جهاز تاني. <Link to="/">ارجع للرئيسية</Link>
      </p>
    )
  }

  return (
    <Issue
      draft={draft}
      items={items}
      stock={stock}
      movements={movements}
      kits={{
        kits,
        loaded: kitsLoaded,
        denied,
        // Offline the write waits; a refusal shows in the sync pill.
        onSave: (kit) => void saveKit(kit).catch(() => undefined),
        onDelete: (kitId) => void deleteKit(kitId).catch(() => undefined),
      }}
      today={cairoToday()}
      sealed={sealed}
      duplicateNumber={hasDuplicateNumber(issueBatches, id, draft.number)}
      servedBefore={sealed ? [] : permitsServedBefore(draft.permits, issueBatches, id)}
      reps={reps}
      step={params.get('step') === 'review' ? 'review' : 'items'}
      // The state goes along: it is what tells one new batch from the next (see IssueFlow).
      onStep={(step) =>
        setParams(step === 'review' ? { step } : {}, { state: location.state as unknown })
      }
      onChange={update}
      onPost={post}
      onCancel={cancel}
      onPrint={print}
      paper={
        posted && issuePaperReady({ batch: posted, movements }) ? (
          <IssuePaper batch={posted} items={items} movements={movements} />
        ) : null
      }
      signed={
        posted ? (
          <SignedPapers
            docId={id}
            name={`إذن صرف دفعة ${posted.number}`}
            cancelled={posted.status === 'cancelled'}
          />
        ) : null
      }
      returns={posted ? <IssueReturn batch={posted} /> : null}
      onExit={leave}
      onDelete={remove}
      stored={held}
      onFinish={() => void navigate('/')}
      // Once the cancel is in the ledger (the copy is worked out on the stock it gave back) and the
      // drafts are known (its number must not be one of theirs).
      onCorrect={posted?.status === 'cancelled' && issueBatchesLoaded ? correct : undefined}
      onNewBatch={() => void navigate('/issue', { state: { fresh: Date.now() } })}
    />
  )
}

/** One document on the route: a new one is held by its editor, any other is read first. */
function IssueRoute({ id, isNew }: { readonly id: string; readonly isNew: boolean }) {
  const load = useIssueLoad(isNew ? undefined : id)

  if (load.status === 'loading') return <p className={styles.note}>جاري التحميل...</p>
  if (load.status === 'missing') {
    return (
      <p className={styles.warning} role="alert">
        الدفعة دي مش موجودة على الجهاز ده. لو لسه متعملش عليها مزامنة، استنى النت وجرّب تاني.
      </p>
    )
  }
  return <IssueEditor id={id} initial={load.draft} sealed={load.sealed} isNew={isNew} />
}

/** The issuing route: `/issue` starts a draft, `/issue/:id` opens a draft or a posted batch. */
export default function IssueFlow() {
  const { id } = useParams()
  const location = useLocation()
  // Not `location.key`: moving to the review step is a new history entry of the same batch.
  const fresh = (location.state as { readonly fresh?: number } | null)?.fresh ?? 0
  const { docId, isNew } = useDocId(id, fresh)
  return <IssueRoute key={docId} id={docId} isNew={isNew} />
}
