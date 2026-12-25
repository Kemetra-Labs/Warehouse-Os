import { useMemo, useState } from 'react'
import { useLeave } from './useLeave'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../../app/AuthProvider'
import { useData } from '../../data/DataProvider'
import { getDeviceId } from '../../data/deviceId'
import { deleteDraftDoc } from '../../data/repos/entries'
import { copyInvoicePages, deleteDraftPages } from '../../data/repos/invoicePages'
import { cancelReceiptDoc, postReceipt, saveDraft } from '../../data/repos/receipts'
import type { CancelAttempt } from '../../data/posting'
import type { PostResult } from '../../data/posting'
import { correctedReceipt } from '../../domain/correctedCopy'
import { cairoToday } from '../../domain/dates'
import type { ReceiptDraft } from '../../domain/receipt'
import { isBlankDraft, splitOpenLine, withFittingReasons } from '../../domain/receiptEdit'
import { recentNames } from '../../domain/recentNames'
import { SignedPapers } from '../components/SignedPapers'
import { downloadReceiptPrint } from './exportActions'
import { Receive } from './Receive'
import { ReceiptReview, type SealInfo } from './ReceiptReview'
import { useDeletedElsewhere } from './useDeletedElsewhere'
import { useDocId } from './useDocId'
import { useDraftAutosave, type AutosaveAdapter } from './useDraftAutosave'
import { draftOf, useReceiptLoad } from './useReceiptLoad'
import { ReceiptPaper } from './PermitPaper'
import styles from './Receive.module.css'
import { docNo } from '../../domain/itemLabel'

const NOT_LOADED: CancelAttempt = {
  ok: false,
  problem: { code: 'incomplete', message: 'الإذن لسه بيتحمّل. استنى لحظة وجرّب تاني.' },
}

const NOT_LOADED_PRINT = 'الإذن لسه بيتحمّل. استنى لحظة وجرّب تاني.'

const RECEIPT_AUTOSAVE: AutosaveAdapter<ReceiptDraft> = { save: saveDraft, isBlank: isBlankDraft }

interface EditorProps {
  readonly id: string
  readonly initial: ReceiptDraft
  readonly sealed: SealInfo | null
  readonly isNew: boolean
  /** Starts another receipt (after posting this one). */
  readonly onNew: () => void
}

/** Holds the draft while it is edited. The receive and review steps share it. */
function ReceiptEditor({ id, initial, sealed, isNew, onNew }: EditorProps) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { state } = useAuth()
  const { items, receipts, outbox, movements } = useData()
  // A receipt left with a line half filled in opens on that line, not on the review of it.
  const [start] = useState(() =>
    sealed || params.get('step') === 'review'
      ? { draft: initial, open: null }
      : splitOpenLine(initial),
  )
  const [draft, setDraft] = useState(start.draft)
  // Only for the first opening of the counting step: coming back from the review has none.
  const [open, setOpen] = useState(start.open)
  // Posting or cancelling here seals the receipt for the rest of this editor's life, so the
  // browser back from `?step=review` can never bring the editable receive screen back.
  const [seal, setSeal] = useState<SealInfo | null>(sealed)
  const { id: addressed } = useParams()
  const { search } = useLocation()
  // Once saved, a new receipt has an address of its own: a reload opens it, not a blank one.
  const autosave = useDraftAutosave(id, isNew, RECEIPT_AUTOSAVE, () => {
    if (addressed === undefined) void navigate(`/receive/${id}${search}`, { replace: true })
  })
  const leave = useLeave(sealed !== null)
  const existing = useMemo(
    () =>
      receipts.map((r) => ({
        id: r.id,
        deliveryNo: r.deliveryNo,
        supplier: r.supplier,
        status: r.status,
      })),
    [receipts],
  )

  const suppliers = useMemo(() => recentNames(receipts.map((r) => r.supplier)), [receipts])

  const update = (next: ReceiptDraft): void => {
    setDraft(next)
    autosave.schedule(next)
  }

  // What the review shows and posts. A receipt opened after it was posted is shown as recorded.
  const checked = useMemo(() => (sealed ? draft : withFittingReasons(draft)), [sealed, draft])

  const post = async (): Promise<PostResult> => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    autosave.pause()
    try {
      const result = await postReceipt(
        { id, draft: checked, items, existing, uid: state.user.uid, deviceId: getDeviceId() },
        outbox,
      )
      if (result.ok) setSeal({ variant: 'posted', day: cairoToday() })
      else autosave.resume()
      return result
    } catch (err) {
      autosave.resume()
      throw err
    }
  }

  const cancel = (reason: string): Promise<CancelAttempt> => {
    if (state.status !== 'signedIn') return Promise.reject(new Error('not signed in'))
    const receipt = receipts.find((r) => r.id === id)
    if (!receipt) return Promise.resolve(NOT_LOADED)
    return cancelReceiptDoc(
      receipt,
      { reason, movements, uid: state.user.uid, deviceId: getDeviceId() },
      outbox,
    ).then((attempt) => {
      if (attempt.ok) setSeal({ variant: 'cancelled', day: cairoToday(), reason: reason.trim() })
      return attempt
    })
  }

  const posted = receipts.find((r) => r.id === id && r.status !== 'draft')
  /** A posting the server refused can be sent again from the unsent list: it keeps its photos. */
  const dropPages = async (): Promise<void> => {
    const waiting = (await outbox.list()).some((e) => e.id === id)
    if (!waiting) await deleteDraftPages(id)
  }

  const remove = (): void => {
    autosave.pause()
    // Offline the delete waits in the queue like any write; a refusal shows in the sync pill.
    deleteDraftDoc(id).catch(() => undefined)
    if (!posted) void dropPages().catch(() => undefined)
    void navigate('/', { replace: true })
  }

  const held = receipts.some((r) => r.id === id)
  const gone = useDeletedElsewhere(held, autosave)

  /** A new draft with what this cancelled receipt had, opened to be corrected. It copies the record, not
      what this screen loaded: another device may have posted other lines under the same draft. */
  const correct = (): void => {
    if (!posted) return
    const copyId = crypto.randomUUID()
    const copy = correctedReceipt(draftOf(posted), cairoToday(), items)
    // Queued locally at once, so the page it opens finds it even offline.
    saveDraft(copyId, copy).catch(() => undefined)
    copyInvoicePages(id, copyId).catch(() => undefined)
    void navigate(`/receive/${copyId}`)
  }

  const print = (): Promise<void> => {
    const receipt = receipts.find((r) => r.id === id)
    if (!receipt) return Promise.reject(new Error(NOT_LOADED_PRINT))
    return downloadReceiptPrint({ receipt, items })
  }

  if (gone && !seal) {
    return (
      <p className={styles.notice} role="alert">
        المسودة دي اتمسحت من جهاز تاني. <Link to="/">ارجع للرئيسية</Link>
      </p>
    )
  }
  if (seal || params.get('step') === 'review') {
    return (
      <ReceiptReview
        draft={checked}
        items={items}
        existing={existing}
        selfId={id}
        today={cairoToday()}
        movements={movements}
        sealed={seal}
        onChange={update}
        onBack={() => setParams({})}
        onPost={post}
        onCancel={cancel}
        onPrint={print}
        paper={posted ? <ReceiptPaper receipt={posted} items={items} /> : null}
        signed={
          posted ? (
            <SignedPapers
              docId={id}
              name={`إذن استلام ${docNo(posted.deliveryNo)}`}
              cancelled={posted.status === 'cancelled'}
            />
          ) : null
        }
        onFinish={() => void navigate('/')}
        onCorrect={posted?.status === 'cancelled' ? correct : undefined}
        onExit={leave}
        onNew={onNew}
      />
    )
  }
  return (
    <Receive
      draft={draft}
      items={items}
      existing={existing}
      selfId={id}
      onChange={update}
      onOpenExisting={(otherId) => void navigate(`/receive/${otherId}`)}
      initialOpen={open}
      suppliers={suppliers}
      onKeep={autosave.schedule}
      onReview={() => {
        setOpen(null)
        setParams({ step: 'review' })
      }}
      onDelete={remove}
      stored={held}
      onExit={() => void navigate('/')}
    />
  )
}

/** The receiving route: `/receive` starts a draft, `/receive/:id` opens a draft or a posted receipt. */
export default function ReceiptFlow() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { docId, isNew, renew } = useDocId(id)
  const load = useReceiptLoad(isNew ? undefined : docId)

  if (load.status === 'loading') return <p className={styles.note}>جاري التحميل...</p>
  if (load.status === 'missing') {
    return (
      <p className={styles.notice} role="alert">
        الإذن ده مش موجود على الجهاز ده. لو لسه متعملش عليه مزامنة، استنى النت وجرّب تاني.
      </p>
    )
  }
  return (
    <ReceiptEditor
      key={docId}
      id={docId}
      initial={load.draft}
      sealed={load.sealed}
      isNew={isNew}
      onNew={() => {
        // The address may be `/receive` already, and then going there changes nothing.
        if (id === undefined) renew()
        void navigate('/receive')
      }}
    />
  )
}
