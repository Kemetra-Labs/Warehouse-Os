import { useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../../app/AuthProvider'
import type { ManualAttempt } from '../../data/posting'
import type { ItemRow } from '../../data/deriveLedger'
import { useData } from '../../data/DataProvider'
import { getDeviceId } from '../../data/deviceId'
import { postManualMovement } from '../../data/repos/movements'
import { payloadOf } from '../../data/post'
import { useLedger } from '../../data/useLedger'
import { useOutboxEntries } from '../../data/useOutboxEntries'
import { validateManual, type ManualInput, type ManualProblem } from '../../domain/adjust'
import { cairoToday } from '../../domain/dates'
import { formatMoney } from '../../domain/money'
import { negativeTrail, type NegativeTrail } from '../../domain/negative'
import { Bdi } from '../components/Bdi'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { KeptNotice } from '../components/KeptNotice'
import { useKeptForm } from '../useKeptForm'
import styles from './Adjust.module.css'
import { ItemName } from '../components/ItemName'
import {
  formOfMovement,
  initialForm,
  shelfForm,
  toManualInput,
  type AdjustFormState,
  type Direction,
  type ShelfCount,
} from './adjustForm'
import { NegativeCause, type Cause } from './NegativeCause'
import { usePageBar } from '../components/PageBar'
import { replaceOnType } from '../components/replaceOnType'

const RETURN_PRESETS = ['رجع من المندوب', 'مرتجع من المستشفى'] as const
const ADJUST_PRESETS = ['جرد', 'تالف', 'فرق عدّ'] as const
const SAVE_FAILED = 'ما قدرناش نسجّل الحركة. جرّب تاني.'

const signedQty = (n: number): string => (n > 0 ? `+${n}` : String(n))

const formSchema = z.object({
  typed: z.object({
    kind: z.enum(['return', 'adjust']),
    direction: z.enum(['up', 'down']),
    qtyText: z.string(),
    reason: z.string(),
    businessDate: z.string(),
  }),
  cause: z.enum(['delivery', 'wrong-receipt', 'return', 'wrong-issue', 'counted']).nullable(),
  count: z.object({
    shelfText: z.string(),
    note: z.string(),
    book: z.object({ balance: z.number(), moves: z.number() }),
  }),
})
interface Form {
  readonly typed: AdjustFormState
  readonly cause: Cause | null
  readonly count: ShelfCount
}

interface FieldsProps {
  readonly form: AdjustFormState
  readonly today: string
  /** The kind is settled already: it is not asked. */
  readonly returnOnly: boolean
  readonly onChange: (patch: Partial<AdjustFormState>) => void
}

function Choice<T extends string>(props: {
  readonly legend: string
  readonly value: T
  readonly options: readonly { readonly value: T; readonly label: string }[]
  readonly onPick: (value: T) => void
}) {
  return (
    <fieldset className={styles.choice}>
      <legend>{props.legend}</legend>
      {props.options.map((o) => (
        <label key={o.value} className={styles.option}>
          <input
            type="radio"
            name={props.legend}
            checked={props.value === o.value}
            onChange={() => props.onPick(o.value)}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  )
}

function Fields({ form, today, returnOnly, onChange }: FieldsProps) {
  const presets = form.kind === 'return' ? RETURN_PRESETS : ADJUST_PRESETS
  return (
    <>
      {returnOnly ? null : (
        <Choice
          legend="نوع الحركة"
          value={form.kind}
          options={[
            { value: 'return', label: 'مرتجع (رجع للمخزن)' },
            { value: 'adjust', label: 'تسوية (زيادة أو نقص)' },
          ]}
          onPick={(kind) => onChange({ kind })}
        />
      )}
      {form.kind === 'adjust' ? (
        <Choice<Direction>
          legend="اتجاه التسوية"
          value={form.direction}
          options={[
            { value: 'up', label: 'زيادة في الرصيد' },
            { value: 'down', label: 'نقص من الرصيد' },
          ]}
          onPick={(direction) => onChange({ direction })}
        />
      ) : null}
      <label className={`${styles.field} ${styles.qty}`}>
        <span>الكمية</span>
        <input
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          value={form.qtyText}
          onFocus={replaceOnType}
          onChange={(e) => onChange({ qtyText: e.target.value })}
        />
      </label>
      <label className={styles.field}>
        <span>تاريخ الحركة</span>
        <input
          type="date"
          max={today}
          value={form.businessDate}
          onChange={(e) => onChange({ businessDate: e.target.value })}
        />
      </label>
      <div className={styles.presets}>
        {presets.map((preset) => (
          <Button key={preset} onClick={() => onChange({ reason: preset })}>
            {preset}
          </Button>
        ))}
      </div>
      <label className={styles.field}>
        <span>السبب</span>
        <input
          type="text"
          dir="auto"
          autoComplete="off"
          value={form.reason}
          onChange={(e) => onChange({ reason: e.target.value })}
        />
      </label>
    </>
  )
}

function ShelfFields(props: {
  readonly count: Pick<ShelfCount, 'shelfText' | 'note'>
  readonly onChange: (patch: Partial<Pick<ShelfCount, 'shelfText' | 'note'>>) => void
}) {
  const { count, onChange } = props
  return (
    <>
      <label className={`${styles.field} ${styles.qty}`}>
        <span>موجود على الرف كام؟ (لو مفيش اكتب 0)</span>
        <input
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          value={count.shelfText}
          onFocus={replaceOnType}
          onChange={(e) => onChange({ shelfText: e.target.value })}
        />
      </label>
      <label className={styles.field}>
        <span>ملاحظة (اختياري)</span>
        <input
          type="text"
          dir="auto"
          autoComplete="off"
          value={count.note}
          onChange={(e) => onChange({ note: e.target.value })}
        />
      </label>
    </>
  )
}

export interface AdjustViewProps {
  readonly row: ItemRow
  /** Where to look when the item is below zero. */
  readonly trail: NegativeTrail
  /** False while the open receipts may not all be here. */
  readonly draftsKnown: boolean
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  /** What the form opens with; empty when absent. */
  readonly initial?: AdjustFormState
  /** Queues the movement. It works offline: the answer comes as soon as the outbox holds it. */
  readonly onSave: (input: ManualInput) => Promise<ManualAttempt>
}

/** The movement the form describes now, or why it cannot be saved yet. */
function currentProblems(
  form: AdjustFormState,
  row: ItemRow,
  today: string,
): { input: ManualInput | null; problems: readonly ManualProblem[] } {
  const result = toManualInput(form, {
    itemCode: row.item.code,
    priceMinor: row.item.priceMinor,
  })
  if (!result.ok) return { input: null, problems: result.problems }
  const problems = validateManual(result.input, today)
  return { input: problems.length === 0 ? result.input : null, problems }
}

function Done({ saved, code }: { readonly saved: ManualInput; readonly code: string }) {
  return (
    <div className={styles.done} role="status" data-testid="adjust-done">
      <p>
        اتسجّلت: {saved.kind === 'return' ? 'مرتجع' : 'تسوية'} <Bdi>{signedQty(saved.qty)}</Bdi>. لو
        النت مش موجود هتتبعت أول ما يرجع.
      </p>
      <Link to={`/items/${code}`}>رجوع لكارت الصنف</Link>
    </div>
  )
}

/** A return (مرتجع) or a signed adjustment (تسوية) of one item: a new movement, with a reason. */
export function AdjustView({ row, trail, draftsKnown, today, initial, onSave }: AdjustViewProps) {
  usePageBar('مرتجع وتسوية', { to: `/items/${row.item.code}`, label: 'كارت الصنف' })
  const book = { balance: row.balance, moves: trail.moves }
  const kept = useKeptForm<Form>({
    // A refused movement being put right is held by the outbox already.
    formKey: initial ? null : `adjust-${row.item.code}`,
    schema: formSchema,
    fresh: () => ({
      typed: initial ?? initialForm(today),
      cause: null,
      count: { shelfText: '', note: '', book },
    }),
    today,
    reopen: (f, openedOn) =>
      f.typed.businessDate === openedOn ? { ...f, typed: { ...f.typed, businessDate: today } } : f,
  })
  const { typed, cause, count } = kept.form
  const [saved, setSaved] = useState<ManualInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  /** Set at the first tap: the sheet's button is still there while it closes. */
  const sent = useRef(false)
  const { item } = row
  // While it saves, the balance may already have moved: the question stays until it is done.
  const below = row.balance < 0 || (busy && cause !== null)
  const counting = below && cause === 'counted'
  const returning = below && cause === 'return'
  const settledItself = !below && cause !== null
  // Pieces may have moved since the shelf was counted: the number no longer says what is there.
  const recount =
    counting &&
    !busy &&
    count.shelfText !== '' &&
    (count.book.balance !== row.balance || count.book.moves !== trail.moves)
  const shelf = recount ? { ...count, shelfText: '' } : count
  const form = counting
    ? shelfForm(shelf, today)
    : returning
      ? { ...typed, kind: 'return' as const }
      : typed
  const started = counting ? shelf.shelfText.trim() !== '' : form.reason.trim() !== ''

  const { input, problems } = currentProblems(form, row, today)
  const change = (patch: Partial<AdjustFormState>): void =>
    kept.change((f) => ({ ...f, typed: { ...f.typed, ...patch } }))

  const pick = (next: Cause): void => {
    kept.change((f) => ({ ...f, cause: next, typed: initialForm(today) }))
    setError(null)
  }
  const changeCount = (patch: Partial<ShelfCount>): void =>
    kept.change((f) => ({ ...f, count: { ...shelf, book, ...patch } }))

  const after = row.balance + (input?.qty ?? 0)
  /** Typed right or not, it takes the book below what a shelf can hold. */
  const sinks = input !== null && input.qty < 0 && after < 0

  const save = (): void => {
    if (!input || sent.current) return
    sent.current = true
    setAsking(false)
    setBusy(true)
    setError(null)
    onSave(input)
      .then((result) => {
        if (result.ok) {
          kept.saved()
          return setSaved(input)
        }
        setError(result.problems.map((p) => p.message).join(' '))
      })
      .catch(() => setError(SAVE_FAILED))
      .finally(() => {
        sent.current = false
        setBusy(false)
      })
  }

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="adjust-title">
      <nav data-page-back aria-label="تنقل">
        <Link to={`/items/${item.code}`}>كارت الصنف</Link>
      </nav>
      <header className={styles.head}>
        <h1 data-page-title id="adjust-title" className={styles.title}>
          مرتجع وتسوية
        </h1>
        <p className={styles.meta}>
          <ItemName item={item} /> · <Bdi>{item.code}</Bdi> · الرصيد <Bdi>{row.balance}</Bdi>
          {row.pendingSettlement ? ' · تسوية معلّقة' : ''}
        </p>
      </header>

      {saved ? (
        <Done saved={saved} code={item.code} />
      ) : (
        <>
          <KeptNotice of={kept} />
          {below ? (
            <NegativeCause
              code={item.code}
              trail={trail}
              draftsKnown={draftsKnown}
              cause={cause}
              onPick={pick}
            />
          ) : null}
          {settledItself ? (
            <p className={styles.preview} role="status">
              الرصيد اتغيّر وبقى <Bdi>{row.balance}</Bdi>، ومبقاش بالسالب.
            </p>
          ) : null}
          {recount ? (
            <p className={styles.error} role="alert">
              الرصيد اتغيّر بعد ما عدّيت. عدّ تاني واكتب الرقم.
            </p>
          ) : null}
          {counting ? <ShelfFields count={shelf} onChange={changeCount} /> : null}
          {!below || returning ? (
            <Fields form={form} today={today} returnOnly={returning} onChange={change} />
          ) : null}
        </>
      )}
      {saved || (below && !counting && !returning) ? null : (
        <>
          <p className={styles.preview} data-testid="adjust-preview">
            السعر <Bdi>{formatMoney(item.priceMinor)}</Bdi> ج
            {input ? (
              <>
                {' '}
                · الرصيد بعد الحركة <Bdi>{after}</Bdi>
              </>
            ) : null}
          </p>
          {problems.length > 0 && started && !busy ? (
            <ul className={styles.issues} aria-label="لسه ناقص">
              {problems.map((p, i) => (
                <li key={`${p.code}-${i}`}>{p.message}</li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <div className={styles.footer}>
            <Button
              variant="primary"
              size="main"
              disabled={input === null || busy}
              onClick={() => (sinks ? setAsking(true) : save())}
            >
              {form.kind === 'return' ? 'سجّل المرتجع' : 'سجّل التسوية'}
            </Button>
          </div>
          <BottomSheet
            open={asking && sinks}
            title="الرصيد هينزل تحت الصفر"
            onClose={() => setAsking(false)}
          >
            <div className={styles.confirm} data-testid="below-zero">
              <p>
                <ItemName item={item} />: الرصيد دلوقتي <Bdi>{row.balance}</Bdi>، وبعد التسوية هيبقى{' '}
                <Bdi>{after}</Bdi>. راجع الكمية قبل ما تسجّل.
              </p>
              <Button variant="primary" onClick={() => setAsking(false)}>
                ارجع أراجع الكمية
              </Button>
              <Button variant="danger" onClick={save}>
                الرقم صح، سجّلها
              </Button>
            </div>
          </BottomSheet>
        </>
      )}
    </section>
  )
}

/** The route `/items/:code/adjust`. `?fix=` corrects a movement the server refused. */
export function Adjust() {
  const { code = '' } = useParams()
  const [params] = useSearchParams()
  const fixing = params.get('fix')
  return fixing === null ? (
    <AdjustItem code={code} />
  ) : (
    <FixRefused key={fixing} code={code} id={fixing} />
  )
}

/** The form with what was refused in it. Saved, it goes under the same id and takes its place. */
function FixRefused({ code, id }: { readonly code: string; readonly id: string }) {
  const { entries, loaded } = useOutboxEntries(useData().outbox)
  // As it was when the screen opened: once saved, the entry is no longer a refused one.
  const [refused, setRefused] = useState<AdjustFormState | null>(null)
  if (refused) return <AdjustItem code={code} refused={{ id, form: refused }} />
  if (!loaded) return <p className={styles.meta}>جاري التحميل...</p>
  const row = entries.find((e) => e.id === id && e.status === 'failed')
  const movement = row && payloadOf(row)?.entry.movements[0]
  if (movement?.itemCode === code) setRefused(formOfMovement(movement))
  return (
    <p className={styles.meta} role="alert">
      الحركة دي مش محتاجة تصليح دلوقتي. <Link to="/unsent">شوف المستندات اللي ما اتبعتتش</Link>
    </p>
  )
}

interface AdjustItemProps {
  readonly code: string
  /** A refused movement being corrected, by its id. */
  readonly refused?: { readonly id: string; readonly form: AdjustFormState }
}

function AdjustItem({ code, refused }: AdjustItemProps) {
  const ledger = useLedger()
  const { outbox, movements, receipts, issueBatches, issueBatchesLoaded, stale } = useData()
  const { state } = useAuth()
  const row = ledger.byCode.get(code)
  const trail = useMemo(
    () => negativeTrail({ itemCode: code, movements, receipts, issueBatches }),
    [code, movements, receipts, issueBatches],
  )

  if (!row) {
    return (
      <section data-column="form" className={styles.screen}>
        <h1 className={styles.title}>الصنف ده مش موجود</h1>
        <p className={styles.meta}>
          مفيش صنف بالكود <Bdi>{code}</Bdi>. <Link to="/items">ارجع لقائمة الأصناف</Link>
        </p>
      </section>
    )
  }

  const save = (form: ManualInput): Promise<ManualAttempt> => {
    if (state.status !== 'signedIn') return Promise.reject(new Error('not signed in'))
    // One id per press of "save": a retry of the same call writes the movement at most once.
    return postManualMovement(
      {
        id: refused?.id ?? crypto.randomUUID(),
        form,
        uid: state.user.uid,
        deviceId: getDeviceId(),
      },
      outbox,
    )
  }
  // The form opens from the balance as it is now; a different item gets a fresh form.
  return (
    <AdjustView
      key={code}
      row={row}
      trail={trail}
      draftsKnown={issueBatchesLoaded && !stale}
      today={cairoToday()}
      {...(refused ? { initial: refused.form } : {})}
      onSave={save}
    />
  )
}
