import { useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../app/AuthProvider'
import { useData } from '../../data/DataProvider'
import { getDeviceId } from '../../data/deviceId'
import type { CancelAttempt, ReturnAttempt } from '../../data/posting'
import { cancelSupplierReturn, postSupplierReturn } from '../../data/repos/movements'
import { useLedger } from '../../data/useLedger'
import { cairoToday } from '../../domain/dates'
import { formatDay, formatExpiry, parseQtyInput } from '../../domain/fieldInput'
import { batchBalances, itemBalances, type BatchBalance } from '../../domain/ledger'
import type { MovementRow } from '../../domain/entry'
import { formatMoney, lineTotalMinor } from '../../domain/money'
import {
  newReturnId,
  nextReturnNumber,
  returnProblems,
  supplierReturns,
  type ReturnInput,
  type SupplierReturn,
} from '../../domain/supplierReturn'
import { NO_SUPPLIER, supplierStatements } from '../../domain/supplierStatement'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { usePageBar } from '../components/PageBar'
import { CancelAction } from '../components/CancelAction'
import { ItemName } from '../components/ItemName'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { KeptNotice } from '../components/KeptNotice'
import { replaceOnType } from '../components/replaceOnType'
import { useKeptForm } from '../useKeptForm'
import styles from './SupplierReturn.module.css'
import { SignedPapers } from '../components/SignedPapers'
import { PaperButton, ReturnPaper } from './PermitPaper'

const HOME = '/company-return'
const OTHER = '__other'
const PRESETS = ['تالف', 'قربت صلاحيته', 'منتهي الصلاحية', 'جه غلط'] as const
const SAVE_FAILED = 'المرتجع ما اتسجّلش. دوس تاني.'
const CANCEL_NOUN = { word: 'إذن المرتجع', cancelled: 'اتلغى' }

const pieces = (n: number): string => `${n} قطعة`
const TO_MORE = { to: '/more', label: 'المزيد' }
const TO_PERMITS = { to: HOME, label: 'أذون المرتجع' }

/** The permits so far, and the way to make one. */
export default function SupplierReturns() {
  const { movements } = useData()
  const permits = useMemo(() => supplierReturns(movements), [movements])
  usePageBar('مرتجع للشركة', TO_MORE)
  return (
    <section data-column="form" className={styles.screen} aria-labelledby="return-title">
      <nav data-page-back aria-label="تنقل">
        <Link to="/more">المزيد</Link>
      </nav>
      <h1 data-page-title id="return-title" className={styles.title}>
        مرتجع للشركة
      </h1>
      <p className={styles.meta}>أصناف راجعة للشركة: بتتخصم من الرصيد، وليها إذن يتطبع ويتوقّع.</p>
      <Link className={styles.start} to={`${HOME}/new`}>
        إذن مرتجع جديد
      </Link>
      {permits.length === 0 ? (
        <p className={styles.meta}>لسه ما اتعملش أي إذن مرتجع.</p>
      ) : (
        <ul className={styles.list} aria-label="أذون المرتجع">
          {permits.map((p) => (
            <li key={p.id}>
              <Link to={`${HOME}/${p.id}`} className={styles.row}>
                <span>
                  <b>
                    إذن {p.number} · {p.supplier}
                  </b>
                  <small>
                    {formatDay(p.day)} · {p.reason}
                  </small>
                </span>
                <strong>{p.cancelled ? 'ملغي' : pieces(p.pieces)}</strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export interface Draft {
  readonly key: number
  readonly itemCode: string
  readonly qtyText: string
  /** The batch chosen, kept as it is whatever arrives meanwhile. */
  readonly batch: { readonly batchNo: string; readonly expiry: string | null } | null
}

/** A line as it is kept on the device until the permit is saved. */
export const draftSchema = z.object({
  key: z.number(),
  itemCode: z.string(),
  qtyText: z.string(),
  batch: z.object({ batchNo: z.string(), expiry: z.string().nullable() }).nullable(),
})

const formSchema = z.object({
  id: z.string(),
  company: z.string(),
  other: z.string(),
  day: z.string(),
  reason: z.string(),
  lines: z.array(draftSchema).readonly(),
})
type Form = z.infer<typeof formSchema>

const batchValue = (b: { readonly batchNo: string | null; readonly expiry: string | null }) =>
  `${b.batchNo ?? ''}|${b.expiry ?? ''}`

export interface NewReturnViewProps {
  readonly items: readonly Item[]
  readonly companies: readonly string[]
  readonly movements: readonly MovementRow[]
  readonly number: number
  readonly today: string
  readonly onSave: (permit: ReturnInput) => Promise<ReturnAttempt>
  readonly onSaved: (id: string) => void
}

export function LineRow(props: {
  readonly line: Draft
  readonly item: Item | undefined
  readonly held: number
  readonly batches: readonly BatchBalance[]
  readonly onChange: (patch: Partial<Draft>) => void
  readonly onRemove: () => void
}) {
  const { line, item, held, batches, onChange, onRemove } = props
  return (
    <li className={styles.line}>
      <p className={styles.name}>
        {item ? <ItemName item={item} /> : <Bdi>{line.itemCode}</Bdi>}
        <small>
          <Bdi>{line.itemCode}</Bdi> · الرصيد <Bdi>{held}</Bdi>
        </small>
      </p>
      <label className={`${styles.field} ${styles.qty}`}>
        <span>الكمية</span>
        <input
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          aria-label={`كمية ${line.itemCode}`}
          value={line.qtyText}
          onFocus={replaceOnType}
          onChange={(e) => onChange({ qtyText: e.target.value })}
        />
      </label>
      {batches.length > 0 || line.batch ? (
        <label className={styles.field}>
          <span>التشغيلة (اختياري)</span>
          <select
            aria-label={`تشغيلة ${line.itemCode}`}
            value={line.batch ? batchValue(line.batch) : ''}
            onChange={(e) => {
              const picked = batches.find((b) => batchValue(b) === e.target.value)
              onChange({
                batch: picked?.batchNo ? { batchNo: picked.batchNo, expiry: picked.expiry } : null,
              })
            }}
          >
            <option value="">مش محددة</option>
            {line.batch && !batches.some((b) => batchValue(b) === batchValue(line.batch!)) ? (
              <option value={batchValue(line.batch)}>{line.batch.batchNo}</option>
            ) : null}
            {batches.map((b) => (
              <option key={batchValue(b)} value={batchValue(b)}>
                {b.label}
                {b.expiry ? ` · ${formatExpiry(b.expiry)}` : ''}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Button onClick={onRemove} aria-label={`شيل ${line.itemCode}`}>
        شيل
      </Button>
    </li>
  )
}

/** The form of a new permit. */
export function NewReturnView(props: NewReturnViewProps) {
  const { items, companies, movements, number, today, onSave, onSaved } = props
  const balances = useMemo(() => itemBalances(movements), [movements])
  const kept = useKeptForm<Form>({
    formKey: 'return',
    schema: formSchema,
    fresh: () => ({
      id: newReturnId(crypto.randomUUID()),
      company: '',
      other: '',
      day: today,
      reason: '',
      lines: [],
    }),
    today,
    // An id of its own: another tab may still hold this form, and save it too.
    reopen: (f, openedOn) => ({
      ...f,
      id: newReturnId(crypto.randomUUID()),
      day: f.day === openedOn ? today : f.day,
    }),
  })
  const { id, company, other, day, reason, lines } = kept.form
  const set = (patch: Partial<Form>): void => kept.change((f) => ({ ...f, ...patch }))
  const setLines = (next: (all: readonly Draft[]) => readonly Draft[]): void =>
    kept.change((f) => ({ ...f, lines: next(f.lines) }))
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sent = useRef(false)
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  // Issues name no batch, so a batch's own number says nothing of what is left of it.
  const batches = (code: string): readonly BatchBalance[] =>
    batchBalances(movements, code).filter((b) => b.batchNo !== null && b.balance > 0)

  const permit: ReturnInput = {
    id,
    number,
    supplier: company === OTHER ? other : company,
    reason,
    businessDate: day,
    lines: lines.map((l) => ({
      itemCode: l.itemCode,
      qty: parseQtyInput(l.qtyText) ?? 0,
      batchNo: l.batch?.batchNo ?? null,
      expiry: l.batch?.expiry ?? null,
      priceMinor: byCode.get(l.itemCode)?.priceMinor ?? 0,
    })),
  }
  const problems = returnProblems(permit, { today, movements })
  const started = lines.length > 0
  const value = permit.lines.reduce((n, l) => n + lineTotalMinor(l.qty, l.priceMinor), 0)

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
    onSave(permit)
      .then((result) => {
        if (result.ok) {
          kept.saved()
          return onSaved(permit.id)
        }
        setError(result.problems.join(' '))
      })
      .catch(() => setError(SAVE_FAILED))
      .finally(() => {
        sent.current = false
        setBusy(false)
      })
  }

  usePageBar(`إذن مرتجع رقم ${permit.number}`, TO_PERMITS)

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="return-title">
      <nav data-page-back aria-label="تنقل">
        <Link to={HOME}>أذون المرتجع</Link>
      </nav>
      <h1 data-page-title id="return-title" className={styles.title}>
        إذن مرتجع رقم {permit.number}
      </h1>
      <KeptNotice of={kept} />
      <fieldset className={styles.fields} disabled={busy}>
        <label className={styles.field}>
          <span>الشركة</span>
          <select value={company} onChange={(e) => set({ company: e.target.value })}>
            <option value="">اختار الشركة</option>
            {/* Kept from before, when the list held it. */}
            {company === '' || company === OTHER || companies.includes(company) ? null : (
              <option value={company}>{company}</option>
            )}
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value={OTHER}>شركة تانية...</option>
          </select>
        </label>
        {company === OTHER ? (
          <label className={styles.field}>
            <span>اسم الشركة</span>
            <input
              type="text"
              dir="auto"
              autoComplete="off"
              value={other}
              onChange={(e) => set({ other: e.target.value })}
            />
          </label>
        ) : null}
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
          <ul className={styles.lines} aria-label="الأصناف الراجعة">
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
        <div className={styles.presets}>
          {PRESETS.map((p) => (
            <Button key={p} onClick={() => set({ reason: p })}>
              {p}
            </Button>
          ))}
        </div>
        <label className={styles.field}>
          <span>سبب المرتجع</span>
          <input
            type="text"
            dir="auto"
            autoComplete="off"
            maxLength={500}
            value={reason}
            onChange={(e) => set({ reason: e.target.value })}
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
        سجّل المرتجع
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

/** The route `/company-return/new`. */
export function NewSupplierReturn() {
  const { movements, receipts, outbox } = useData()
  const ledger = useLedger()
  const { state } = useAuth()
  const navigate = useNavigate()
  const items = useMemo(() => [...ledger.byCode.values()].map((r) => r.item), [ledger])
  const companies = useMemo(
    () =>
      supplierStatements({ receipts, from: '0000', to: '9999' })
        .map((c) => c.name)
        .filter((n) => n !== NO_SUPPLIER),
    [receipts],
  )
  const number = useMemo(() => nextReturnNumber(supplierReturns(movements)), [movements])

  const save = (permit: ReturnInput): Promise<ReturnAttempt> => {
    if (state.status !== 'signedIn') return Promise.reject(new Error('not signed in'))
    const author = { uid: state.user.uid, deviceId: getDeviceId() }
    return postSupplierReturn({ permit, movements, ...author }, outbox)
  }
  return (
    <NewReturnView
      items={items}
      companies={companies}
      movements={movements}
      number={number}
      today={cairoToday()}
      onSave={save}
      onSaved={(id) => void navigate(`${HOME}/${id}`, { replace: true })}
    />
  )
}

/** One permit: what went back, print it, or cancel it. */
export function ReturnDetail({
  permit,
  items,
  onCancel,
}: {
  readonly permit: SupplierReturn
  readonly items: readonly Item[]
  readonly onCancel: (reason: string) => Promise<CancelAttempt>
}) {
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  usePageBar(`إذن مرتجع رقم ${permit.number}`, TO_PERMITS)

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="return-title">
      <nav data-page-back aria-label="تنقل">
        <Link to={HOME}>أذون المرتجع</Link>
      </nav>
      <h1 data-page-title id="return-title" className={styles.title}>
        إذن مرتجع رقم {permit.number}
      </h1>
      <p className={styles.meta}>
        {permit.supplier} · {formatDay(permit.day)} · {permit.reason}
      </p>
      {permit.cancelled ? (
        <p className={styles.error} role="status">
          الإذن ده اتلغى، والرصيد رجع. {permit.cancelReason ? `السبب: ${permit.cancelReason}` : ''}
        </p>
      ) : null}
      <ul className={styles.lines} aria-label="الأصناف الراجعة">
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
              <b>{pieces(l.qty)}</b>
            </li>
          )
        })}
      </ul>
      {permit.cancelled ? null : (
        <p className={styles.preview}>
          {pieces(permit.pieces)} · القيمة <Bdi>{formatMoney(permit.valueMinor)}</Bdi> ج
        </p>
      )}
      <PaperButton ready variant="primary" size="main" />
      <SignedPapers
        docId={permit.id}
        name={`إذن مرتجع رقم ${permit.number}`}
        cancelled={permit.cancelled}
      />
      {permit.cancelled ? null : (
        <CancelAction
          noun={CANCEL_NOUN}
          presets={['اتسجّل غلط', 'الشركة ما استلمتش']}
          summary="الأصناف هترجع للرصيد، والإذن يفضل ظاهر وعليه ملغي."
          onCancel={onCancel}
          onCancelled={() => undefined}
        />
      )}
      <ReturnPaper permit={permit} items={items} />
    </section>
  )
}

/** The route `/company-return/:id`. */
export function SupplierReturnPage() {
  const { id = '' } = useParams()
  const { movements, items, outbox } = useData()
  const { state } = useAuth()
  const permit = useMemo(() => supplierReturns(movements).find((p) => p.id === id), [movements, id])
  if (!permit) {
    return (
      <section data-column="form" className={styles.screen}>
        <h1 className={styles.title}>الإذن ده مش موجود</h1>
        <p className={styles.meta}>
          <Link to={HOME}>أذون المرتجع</Link>
        </p>
      </section>
    )
  }
  const cancel = async (reason: string): Promise<CancelAttempt> => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    const author = { uid: state.user.uid, deviceId: getDeviceId() }
    const result = await cancelSupplierReturn({ permit, reason, movements, ...author }, outbox)
    if (result.ok) return result
    return { ok: false, problem: { code: 'no-reason', message: result.problems.join(' ') } }
  }
  return <ReturnDetail permit={permit} items={items} onCancel={cancel} />
}
