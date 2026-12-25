import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { z } from 'zod'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../../app/AuthProvider'
import { useData } from '../../data/DataProvider'
import { getDeviceId } from '../../data/deviceId'
import type { CancelAttempt, ReturnAttempt } from '../../data/posting'
import { cancelLoanPermit, postLoan, postPayback } from '../../data/repos/movements'
import { useLedger } from '../../data/useLedger'
import { countOf } from '../../domain/arabicCount'
import { cairoToday } from '../../domain/dates'
import type { MovementRow } from '../../domain/entry'
import { formatDay, parseQtyInput } from '../../domain/fieldInput'
import { batchBalances, itemBalances, type BatchBalance } from '../../domain/ledger'
import {
  loanProblems,
  loans,
  loanSide,
  newLoanId,
  nextLoanNumber,
  openLoans,
  paybackProblems,
  type Loan,
  type LoanInput,
  type LoanPermit,
  type LoanSide,
  type PaybackInput,
} from '../../domain/loan'
import { paybackDocId } from '../../domain/signedPapers'
import { formatMoney, lineTotalMinor } from '../../domain/money'
import { namesByUse } from '../../domain/recentNames'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { CancelAction } from '../components/CancelAction'
import { ItemName } from '../components/ItemName'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { usePageBar } from '../components/PageBar'
import { KeptNotice } from '../components/KeptNotice'
import { useKeptForm } from '../useKeptForm'
import { replaceOnType } from '../components/replaceOnType'
import { SignedPapers } from '../components/SignedPapers'
import { LoanPaper } from './PermitPaper'
import { draftSchema, LineRow, type Draft } from './SupplierReturn'
import styles from './SupplierReturn.module.css'

const HOME = '/loans'
const SAVE_FAILED = 'ما اتسجّلش. دوس تاني.'
const TO_MORE = { to: '/more', label: 'المزيد' }
const TO_LOANS = { to: HOME, label: 'السلف' }

const SIDE = {
  lent: {
    start: 'سلّفنا مستشفى',
    title: 'إذن سلفة',
    did: 'سلّفناه',
    save: 'سجّل السلفة',
    back: 'رجع منه',
    saveBack: 'سجّل الرجوع',
    all: 'كله رجع',
    paid: 'رجع',
  },
  borrowed: {
    start: 'استلفنا من مستشفى',
    title: 'إذن استلاف',
    did: 'استلفناه',
    save: 'سجّل الاستلاف',
    back: 'هنرد منه',
    saveBack: 'سجّل الرد',
    all: 'رد كله',
    paid: 'اترد',
  },
} as const

const status = (loan: Loan): string =>
  loan.cancelled ? 'ملغي' : loan.left === 0 ? 'خلص' : `الباقي ${countOf(loan.left, 'piece')}`

function LoanRows({ label, rows }: { readonly label: string; readonly rows: readonly Loan[] }) {
  return (
    <ul className={styles.list} aria-label={label}>
      {rows.map((l) => (
        <li key={l.id}>
          <Link to={`${HOME}/${l.id}`} className={styles.row}>
            <span>
              <b>
                {SIDE[l.side].did} · {l.hospital}
              </b>
              <small>
                إذن {l.number} · {formatDay(l.day)}
                {l.over > 0 ? ' · رجع أكتر من المطلوب، راجعه' : ''}
              </small>
            </span>
            <strong>{status(l)}</strong>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** The loans either way, and the way to make one. */
export default function Loans() {
  const { movements } = useData()
  const all = useMemo(() => loans(movements), [movements])
  const open = openLoans(all)
  const done = all.filter((l) => !open.includes(l))
  usePageBar('السلف مع المستشفيات', TO_MORE)
  return (
    <section data-column="form" className={styles.screen} aria-labelledby="loans-title">
      <nav data-page-back aria-label="تنقل">
        <Link to="/more">المزيد</Link>
      </nav>
      <h1 data-page-title id="loans-title" className={styles.title}>
        السلف مع المستشفيات
      </h1>
      <p className={styles.meta}>
        اللي سلّفناه بيتخصم من الرصيد، واللي استلفناه بيتضاف، وكل واحد ليه إذن يتطبع لحد ما يرجع.
      </p>
      {(['lent', 'borrowed'] as const).map((side) => (
        <Link key={side} className={styles.start} to={`${HOME}/new?side=${side}`}>
          {SIDE[side].start}
        </Link>
      ))}
      {all.length === 0 ? (
        <p className={styles.meta}>لسه ما اتعملش أي سلف.</p>
      ) : open.length === 0 ? (
        <p className={styles.meta}>مفيش سلف مفتوحة.</p>
      ) : (
        <LoanRows label="سلف مفتوحة" rows={open} />
      )}
      {done.length > 0 ? (
        <details>
          <summary className={styles.meta}>اللي خلص ({done.length})</summary>
          <LoanRows label="سلف خلصت" rows={done} />
        </details>
      ) : null}
    </section>
  )
}

const formSchema = z.object({
  id: z.string(),
  hospital: z.string(),
  day: z.string(),
  note: z.string(),
  lines: z.array(draftSchema).readonly(),
})
type Form = z.infer<typeof formSchema>

const paybackSchema = z.object({
  /** One id until it is saved: the same permit sent again writes nothing twice. */
  id: z.string(),
  day: z.string(),
  /** What is typed, by item code. */
  texts: z.record(z.string(), z.string()),
  /** Items that did not come back of the batch they were lent from. */
  otherBatch: z.array(z.string()).readonly(),
})
type PaybackDraft = z.infer<typeof paybackSchema>

export interface NewLoanViewProps {
  readonly side: LoanSide
  readonly items: readonly Item[]
  readonly hospitals: readonly string[]
  readonly movements: readonly MovementRow[]
  readonly number: number
  readonly today: string
  readonly onSave: (loan: LoanInput) => Promise<ReturnAttempt>
  readonly onSaved: (id: string) => void
}

/** The form of a new loan. */
export function NewLoanView(props: NewLoanViewProps) {
  const { side, items, hospitals, movements, number, today, onSave, onSaved } = props
  const balances = useMemo(() => itemBalances(movements), [movements])
  const kept = useKeptForm<Form>({
    formKey: `loan-${side}`,
    schema: formSchema,
    fresh: () => ({
      id: newLoanId(side, crypto.randomUUID()),
      hospital: '',
      day: today,
      note: '',
      lines: [],
    }),
    today,
    // An id of its own: another tab may still hold this form, and save it too.
    reopen: (f, openedOn) => ({
      ...f,
      id: newLoanId(side, crypto.randomUUID()),
      day: f.day === openedOn ? today : f.day,
    }),
  })
  const { id, hospital, day, note, lines } = kept.form
  const set = (patch: Partial<Form>): void => kept.change((f) => ({ ...f, ...patch }))
  const setLines = (next: (all: readonly Draft[]) => readonly Draft[]): void =>
    kept.change((f) => ({ ...f, lines: next(f.lines) }))
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sent = useRef(false)
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  // Borrowed pieces are not of a batch the store holds.
  const batches = (code: string): readonly BatchBalance[] =>
    side === 'lent'
      ? batchBalances(movements, code).filter((b) => b.batchNo !== null && b.balance > 0)
      : []

  const loan: LoanInput = {
    id,
    number,
    hospital,
    note,
    businessDate: day,
    lines: lines.map((l) => ({
      itemCode: l.itemCode,
      qty: parseQtyInput(l.qtyText) ?? 0,
      batchNo: l.batch?.batchNo ?? null,
      expiry: l.batch?.expiry ?? null,
      priceMinor: byCode.get(l.itemCode)?.priceMinor ?? 0,
    })),
  }
  const problems = loanProblems(loan, { today, movements })
  const started = lines.length > 0
  const value = loan.lines.reduce((n, l) => n + lineTotalMinor(l.qty, l.priceMinor), 0)

  const change = (key: number, patch: Partial<Draft>): void =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const add = (item: Item): void => {
    setLines((all) => {
      // Above every key there is: the lines may have come back from before.
      const key = Math.max(0, ...all.map((l) => l.key)) + 1
      return [...all, { key, itemCode: item.code, qtyText: '', batch: null }]
    })
    setPicking(false)
  }

  const save = (): void => {
    if (sent.current || problems.length > 0) return
    sent.current = true
    setBusy(true)
    setError(null)
    onSave(loan)
      .then((result) => {
        if (result.ok) {
          kept.saved()
          return onSaved(loan.id)
        }
        setError(result.problems.join(' '))
      })
      .catch(() => setError(SAVE_FAILED))
      .finally(() => {
        sent.current = false
        setBusy(false)
      })
  }

  const title = `${SIDE[side].title} رقم ${number}`
  usePageBar(title, TO_LOANS)

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="loans-title">
      <nav data-page-back aria-label="تنقل">
        <Link to={HOME}>السلف</Link>
      </nav>
      <h1 data-page-title id="loans-title" className={styles.title}>
        {title}
      </h1>
      <KeptNotice of={kept} />
      <fieldset className={styles.fields} disabled={busy}>
        <label className={styles.field}>
          <span>المستشفى</span>
          <input
            type="text"
            dir="auto"
            autoComplete="off"
            list="loan-hospitals"
            maxLength={200}
            value={hospital}
            onChange={(e) => set({ hospital: e.target.value })}
          />
        </label>
        <datalist id="loan-hospitals">
          {hospitals.map((h) => (
            <option key={h} value={h} />
          ))}
        </datalist>
        <label className={styles.field}>
          <span>التاريخ</span>
          <input
            type="date"
            max={today}
            value={day}
            onChange={(e) => set({ day: e.target.value })}
          />
        </label>
        {lines.length > 0 ? (
          <ul className={styles.lines} aria-label="أصناف السلف">
            {lines.map((l) => (
              <LineRow
                key={l.key}
                line={l}
                item={byCode.get(l.itemCode)}
                held={balances.get(l.itemCode) ?? 0}
                batches={batches(l.itemCode)}
                onChange={(patch) => change(l.key, patch)}
                onRemove={() => setLines((all) => all.filter((x) => x.key !== l.key))}
              />
            ))}
          </ul>
        ) : null}
        <Button onClick={() => setPicking(true)}>ضيف صنف</Button>
        <label className={styles.field}>
          <span>ملاحظة (اختياري)</span>
          <input
            type="text"
            dir="auto"
            autoComplete="off"
            maxLength={500}
            value={note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </label>
      </fieldset>
      {started ? (
        <p className={styles.preview}>
          القيمة بالسعر الحالي <Bdi>{formatMoney(value)}</Bdi> ج
        </p>
      ) : null}
      {started && problems.length > 0 && !busy ? (
        <ul className={styles.issues} aria-label="لسه ناقص">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <Button variant="primary" size="main" disabled={busy || problems.length > 0} onClick={save}>
        {SIDE[side].save}
      </Button>
      <ItemPickerSheet
        open={picking}
        title="ضيف صنف للإذن"
        items={items}
        onPick={add}
        onClose={() => setPicking(false)}
      />
    </section>
  )
}

/** The route `/loans/new?side=…`. */
export function NewLoan() {
  const { movements, outbox } = useData()
  const ledger = useLedger()
  const { state } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const side: LoanSide = params.get('side') === 'borrowed' ? 'borrowed' : 'lent'
  const items = useMemo(() => [...ledger.byCode.values()].map((r) => r.item), [ledger])
  const all = useMemo(() => loans(movements), [movements])
  const hospitals = useMemo(() => namesByUse(all.map((l) => l.hospital)), [all])

  const save = (loan: LoanInput): Promise<ReturnAttempt> => {
    if (state.status !== 'signedIn') return Promise.reject(new Error('not signed in'))
    const author = { uid: state.user.uid, deviceId: getDeviceId() }
    return postLoan({ loan, movements, ...author }, outbox)
  }
  return (
    <NewLoanView
      key={side}
      side={side}
      items={items}
      hospitals={hospitals}
      movements={movements}
      number={nextLoanNumber(all)}
      today={cairoToday()}
      onSave={save}
      onSaved={(id) => void navigate(`${HOME}/${id}`, { replace: true })}
    />
  )
}

/** The one batch an item was lent from, if it was lent from one alone. */
function lentBatchOf(
  loan: Loan,
  itemCode: string,
): { readonly batchNo: string; readonly expiry: string | null } | null {
  const lines = loan.lines.filter((l) => !l.cancelled && l.itemCode === itemCode)
  const [first] = lines
  if (!first || first.batchNo === null) return null
  const one = lines.every((l) => l.batchNo === first.batchNo && l.expiry === first.expiry)
  return one ? { batchNo: first.batchNo, expiry: first.expiry } : null
}

interface PaybackFormProps {
  readonly loan: Loan
  readonly itemsByCode: ReadonlyMap<string, Item>
  readonly movements: readonly MovementRow[]
  readonly number: number
  readonly today: string
  readonly onSave: (payback: PaybackInput) => Promise<ReturnAttempt>
}

/** What came back, or goes back, now. What is typed stays through whatever arrives meanwhile. */
function PaybackForm(props: PaybackFormProps) {
  const { loan, itemsByCode, movements, number, today, onSave } = props
  const fresh = (): PaybackDraft => ({
    id: crypto.randomUUID(),
    day: today,
    texts: {},
    otherBatch: [],
  })
  const kept = useKeptForm<PaybackDraft>({
    formKey: `payback-${loan.id}`,
    schema: paybackSchema,
    fresh,
    today,
    // An id of its own: another tab may still hold this form, and save it too.
    reopen: (f, openedOn) => ({
      ...f,
      id: crypto.randomUUID(),
      day: f.day === openedOn ? today : f.day,
    }),
  })
  const { id, day, texts, otherBatch } = kept.form
  const set = (patch: Partial<PaybackDraft>): void => kept.change((f) => ({ ...f, ...patch }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sent = useRef(false)
  // A line typed into stays when the other device pays it off, to be refused and not dropped.
  const owed = loan.owed.filter((o) => o.left > 0 || (texts[o.itemCode]?.trim() ?? '') !== '')
  const payback: PaybackInput = {
    id,
    number,
    businessDate: day,
    lines: owed.flatMap((o) => {
      const text = texts[o.itemCode]?.trim() ?? ''
      if (text === '') return []
      const batch = otherBatch.includes(o.itemCode) ? null : lentBatchOf(loan, o.itemCode)
      return [{ itemCode: o.itemCode, qty: parseQtyInput(text) ?? 0, ...batch }]
    }),
  }
  const problems = paybackProblems(loan, payback, { today, movements })
  const started = payback.lines.length > 0

  const save = (): void => {
    if (sent.current || problems.length > 0) return
    sent.current = true
    setBusy(true)
    setError(null)
    onSave(payback)
      .then((result) => {
        if (!result.ok) return setError(result.problems.join(' '))
        kept.saved(fresh())
      })
      .catch(() => setError(SAVE_FAILED))
      .finally(() => {
        sent.current = false
        setBusy(false)
      })
  }

  // Nothing owed and nothing typed. It is asked here, not outside, so that a draft is not lost.
  if (owed.length === 0) return null

  return (
    <fieldset className={styles.fields} disabled={busy}>
      <KeptNotice of={kept} />
      <ul className={styles.lines} aria-label="الباقي من السلف">
        {owed.map((o) => {
          const item = itemsByCode.get(o.itemCode)
          const batch = lentBatchOf(loan, o.itemCode)
          return (
            <li key={o.itemCode} className={styles.line}>
              <p className={styles.name}>
                {item ? <ItemName item={item} /> : <Bdi>{o.itemCode}</Bdi>}
                <small>
                  {SIDE[loan.side].did} {o.qty} · {SIDE[loan.side].paid} {o.back} · الباقي {o.left}
                </small>
              </p>
              <label className={`${styles.field} ${styles.qty}`}>
                <span>{SIDE[loan.side].back}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  autoComplete="off"
                  aria-label={`${SIDE[loan.side].back} ${o.itemCode}`}
                  value={texts[o.itemCode] ?? ''}
                  onFocus={replaceOnType}
                  onChange={(e) => set({ texts: { ...texts, [o.itemCode]: e.target.value } })}
                />
              </label>
              {batch ? (
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={!otherBatch.includes(o.itemCode)}
                    onChange={(e) => {
                      const rest = otherBatch.filter((code) => code !== o.itemCode)
                      set({ otherBatch: e.target.checked ? rest : [...rest, o.itemCode] })
                    }}
                  />
                  <span>
                    رجع بنفس التشغيلة <Bdi>{batch.batchNo}</Bdi>
                  </span>
                </label>
              ) : null}
            </li>
          )
        })}
      </ul>
      <Button
        onClick={() =>
          set({
            texts: Object.fromEntries(
              owed.flatMap((o) => (o.left > 0 ? [[o.itemCode, String(o.left)]] : [])),
            ),
          })
        }
      >
        {SIDE[loan.side].all}
      </Button>
      <label className={styles.field}>
        <span>تاريخ الرجوع</span>
        <input type="date" max={today} value={day} onChange={(e) => set({ day: e.target.value })} />
      </label>
      {started && problems.length > 0 && !busy ? (
        <ul className={styles.issues} aria-label="لسه ناقص">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <Button variant="primary" size="main" disabled={busy || problems.length > 0} onClick={save}>
        {SIDE[loan.side].saveBack}
      </Button>
    </fieldset>
  )
}

export interface LoanDetailProps {
  readonly loan: Loan
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly number: number
  readonly today: string
  readonly onPayback: (payback: PaybackInput) => Promise<ReturnAttempt>
  readonly onCancel: (permit: LoanPermit, reason: string) => Promise<CancelAttempt>
}

/** One loan: what is still owed, taking it back, its permits to print or cancel. */
export function LoanDetail(props: LoanDetailProps) {
  const { loan, items, movements, number, today, onPayback, onCancel } = props
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  // The one permit that is on the page for the printer.
  // By id: two devices with no network can give two permits one number.
  const [printing, setPrinting] = useState<string | null>(null)
  const paper = loan.paybacks.find((p) => p.id === printing) ?? loan
  const words = SIDE[loan.side]
  const title = `${words.title} رقم ${loan.number}`
  usePageBar(title, TO_LOANS)

  const print = (of: string | null): void => {
    flushSync(() => setPrinting(of))
    window.print()
  }
  const cancel = (permit: LoanPermit) => (
    <CancelAction
      noun={{ word: `الإذن ${permit.number}`, cancelled: 'اتلغى' }}
      presets={['اتسجّل غلط']}
      summary="الرصيد هيرجع زي ما كان قبل الإذن، والإذن يفضل ظاهر وعليه ملغي."
      onCancel={(reason) => onCancel(permit, reason)}
      onCancelled={() => undefined}
    />
  )
  const linesOf = (permit: LoanPermit) => (
    <ul className={styles.lines}>
      {permit.lines.map((l) => {
        const item = byCode.get(l.itemCode)
        return (
          <li key={l.id} className={styles.line}>
            <p className={styles.name}>
              {item ? <ItemName item={item} /> : <Bdi>{l.itemCode}</Bdi>}
              <small>
                <Bdi>{l.itemCode}</Bdi>
                {l.batchNo ? (
                  <>
                    {' '}
                    · تشغيلة <Bdi>{l.batchNo}</Bdi>
                  </>
                ) : null}
                {l.cancelled && !permit.cancelled ? ' · اتلغى' : ''}
              </small>
            </p>
            <b>{countOf(l.qty, 'piece')}</b>
          </li>
        )
      })}
    </ul>
  )

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="loans-title">
      <nav data-page-back aria-label="تنقل">
        <Link to={HOME}>السلف</Link>
      </nav>
      <h1 data-page-title id="loans-title" className={styles.title}>
        {title}
      </h1>
      <p className={styles.meta}>
        {loan.hospital} · {formatDay(loan.day)} · {loan.note}
      </p>
      {loan.cancelled ? (
        <p className={styles.error} role="status">
          الإذن ده اتلغى. {loan.cancelReason ? `السبب: ${loan.cancelReason}` : ''}
        </p>
      ) : (
        <p className={styles.preview} role="status">
          {loan.left === 0 ? (
            'خلص: مفيش حاجة باقية.'
          ) : (
            <>
              {status(loan)} · قيمتها <Bdi>{formatMoney(loan.leftMinor)}</Bdi> ج
            </>
          )}
        </p>
      )}
      {loan.over > 0 ? (
        <p className={styles.error} role="alert">
          متسجّل رجوع زيادة {countOf(loan.over, 'piece')}، فالرصيد مش مظبوط. راجع الأذون تحت والغي
          الزيادة.
        </p>
      ) : null}
      {loan.cancelled ? null : (
        <PaybackForm
          loan={loan}
          itemsByCode={byCode}
          movements={movements}
          number={number}
          today={today}
          onSave={onPayback}
        />
      )}
      {linesOf(loan)}
      <Button variant="secondary" onClick={() => print(null)}>
        اطبع الإذن
      </Button>
      <SignedPapers docId={loan.id} name={title} cancelled={loan.cancelled} />
      {loan.cancelled ? null : cancel(loan)}
      {loan.paybacks.map((p) => (
        <section key={p.id} aria-label={`إذن ${p.number}`} className={styles.fields}>
          <p className={styles.name}>
            {words.paid} · إذن {p.number}
            <small>
              {formatDay(p.day)}
              {p.cancelled ? ' · اتلغى' : ''}
            </small>
          </p>
          {linesOf(p)}
          <Button onClick={() => print(p.id)} aria-label={`اطبع إذن ${p.number}`}>
            اطبع
          </Button>
          <SignedPapers
            docId={paybackDocId(loan.id, p.id)}
            name={`إذن رجوع رقم ${p.number}`}
            cancelled={p.cancelled}
          />
          {p.cancelled ? null : cancel(p)}
        </section>
      ))}
      <LoanPaper
        loan={loan}
        permit={paper}
        docId={paper === loan ? loan.id : paybackDocId(loan.id, printing ?? '')}
        items={items}
      />
    </section>
  )
}

/** The route `/loans/:id`. */
export function LoanPage() {
  const { id = '' } = useParams()
  const { movements, items, outbox } = useData()
  const { state } = useAuth()
  const all = useMemo(() => loans(movements), [movements])
  const loan = loanSide(id) === null ? undefined : all.find((l) => l.id === id)
  if (!loan) {
    return (
      <section data-column="form" className={styles.screen}>
        <h1 className={styles.title}>الإذن ده مش موجود</h1>
        <p className={styles.meta}>
          <Link to={HOME}>السلف</Link>
        </p>
      </section>
    )
  }
  const author = () => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    return { uid: state.user.uid, deviceId: getDeviceId() }
  }
  const payback = (input: PaybackInput): Promise<ReturnAttempt> =>
    postPayback({ loan, payback: input, movements, ...author() }, outbox)
  const cancel = async (permit: LoanPermit, reason: string): Promise<CancelAttempt> => {
    const result = await cancelLoanPermit({ loan, permit, reason, movements, ...author() }, outbox)
    if (result.ok) return result
    return { ok: false, problem: { code: 'no-reason', message: result.problems.join(' ') } }
  }
  return (
    <LoanDetail
      key={loan.id}
      loan={loan}
      items={items}
      movements={movements}
      number={nextLoanNumber(all)}
      today={cairoToday()}
      onPayback={payback}
      onCancel={cancel}
    />
  )
}
