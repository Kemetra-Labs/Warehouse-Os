import { Fragment, useId, useState, type FormEvent } from 'react'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import {
  findDuplicateDelivery,
  numberElsewhere,
  type ExistingReceipt,
  type ReceiptDraft,
} from '../../domain/receipt'
import { normalizeDigits } from '../../domain/search'
import { Bdi } from '../components/Bdi'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { TaskBarChip } from '../components/TaskBar'
import styles from './ReceiveHeader.module.css'

export interface ReceiveHeaderProps {
  readonly draft: ReceiptDraft
  readonly existing: readonly ExistingReceipt[]
  readonly selfId: string
  /** Companies already written on receipts, offered while typing. */
  readonly suppliers?: readonly string[]
  readonly onChange: (draft: ReceiptDraft) => void
  /** FR-030b: this delivery note of this company already has a receipt. */
  readonly onOpenExisting: (id: string) => void
}

interface SummaryItem {
  readonly label: string
  readonly value: string
  /** A field the paper note always has: shown in amber with a dash while it is empty. */
  readonly required: boolean
}

/**
 * The header as one chip: the supplier, then the fields the paper note always has (a dash in
 * amber when empty), then the two optional numbers once they are filled.
 */
function summaryOf(draft: ReceiptDraft): SummaryItem[] {
  const invoice = [draft.invoiceNo, formatDay(draft.invoiceDate ?? '')].filter((p) => p !== '')
  // The delivery number is the task bar's title; here it shows only while it is missing.
  const all: SummaryItem[] = [
    { label: 'الشركة', value: draft.supplier.trim(), required: true },
    { label: 'إذن', value: '', required: draft.deliveryNo.trim() === '' },
    { label: 'فاتورة', value: invoice.join(' · '), required: true },
    { label: 'طلب إمداد', value: draft.supplyRequestNo ?? '', required: false },
    { label: 'أمر توريد', value: draft.supplyOrderNo ?? '', required: false },
    { label: 'يوم', value: formatDay(draft.businessDate), required: true },
  ]
  return all.filter((c) => c.required || c.value !== '')
}

/** Step 1 is done enough to count: the header has a supplier or a delivery number, or lines exist. */
export function headerStarted(draft: ReceiptDraft): boolean {
  return draft.supplier.trim() !== '' || draft.deliveryNo.trim() !== '' || draft.lines.length > 0
}

interface FormValues {
  supplier: string
  deliveryNo: string
  invoiceNo: string
  invoiceDate: string
  supplyRequestNo: string
  supplyOrderNo: string
  businessDate: string
}

const valuesOf = (d: ReceiptDraft): FormValues => ({
  supplier: d.supplier,
  deliveryNo: d.deliveryNo,
  invoiceNo: d.invoiceNo,
  invoiceDate: d.invoiceDate ?? '',
  supplyRequestNo: d.supplyRequestNo ?? '',
  supplyOrderNo: d.supplyOrderNo ?? '',
  businessDate: d.businessDate,
})

const orNull = (text: string): string | null => (text.trim() === '' ? null : text.trim())

function applyValues(draft: ReceiptDraft, v: FormValues): ReceiptDraft {
  return {
    ...draft,
    supplier: v.supplier.trim(),
    deliveryNo: normalizeDigits(v.deliveryNo).trim(),
    invoiceNo: normalizeDigits(v.invoiceNo).trim(),
    invoiceDate: orNull(v.invoiceDate),
    supplyRequestNo: orNull(v.supplyRequestNo),
    supplyOrderNo: orNull(v.supplyOrderNo),
    businessDate: v.businessDate || draft.businessDate,
  }
}

interface FieldSpec {
  readonly key: keyof FormValues
  readonly label: string
  readonly type?: 'date'
  readonly ltr?: boolean
  /** Takes the whole row; the rest sit two to a row. */
  readonly wide?: boolean
  /** Not on every paper note: folded under "بيانات زيادة". */
  readonly extra?: boolean
}

const FIELDS: readonly FieldSpec[] = [
  { key: 'supplier', label: 'الشركة', wide: true },
  { key: 'deliveryNo', label: 'رقم الإذن', ltr: true },
  { key: 'invoiceNo', label: 'رقم الفاتورة', ltr: true },
  { key: 'invoiceDate', label: 'تاريخ الفاتورة', type: 'date' },
  { key: 'businessDate', label: 'تاريخ الاستلام', type: 'date' },
  { key: 'supplyRequestNo', label: 'طلب إمداد', ltr: true, extra: true },
  { key: 'supplyOrderNo', label: 'أمر توريد', ltr: true, extra: true },
]

interface HeaderFormProps extends ReceiveHeaderProps {
  readonly onDone: () => void
  /** The submit button: "حفظ" in the sheet, "ابدأ العدّ" as step 1's primary. */
  readonly submitLabel: string
  /** Step 1: the submit is the screen's one primary, fixed in the thumb zone. */
  readonly inline?: boolean
}

function HeaderForm({
  draft,
  existing,
  selfId,
  onChange,
  onOpenExisting,
  onDone,
  submitLabel,
  inline = false,
  suppliers = [],
}: HeaderFormProps) {
  const [opened] = useState(() => valuesOf(draft))
  const [values, setValues] = useState(opened)
  const [touched, setTouched] = useState<readonly (keyof FormValues)[]>([])
  const today = cairoToday()
  const suppliersId = useId()

  /**
   * Only what was typed here, over the receipt as it is now. A field typed in and then cleared
   * counts as typed: step 1 has saved the text by then, and it must go.
   */
  const merged = (now: FormValues, typed: readonly (keyof FormValues)[]): FormValues => {
    const next = { ...valuesOf(draft) }
    for (const key of typed) next[key] = now[key]
    return next
  }

  const change = (key: keyof FormValues, value: string): void => {
    const now = { ...values, [key]: value }
    const typed = touched.includes(key) ? touched : [...touched, key]
    setValues(now)
    setTouched(typed)
    // Step 1 saves as it is typed, so leaving before "ابدأ العدّ" keeps it. A delivery number that
    // another receipt of the company has waits for the button, which opens that receipt; one saved
    // while the company's name was half typed is taken back. The sheet saves on حفظ.
    if (!inline) return
    const next = merged(now, typed)
    const taken = findDuplicateDelivery(existing, next, selfId) !== null
    onChange(applyValues(draft, taken ? { ...next, deliveryNo: opened.deliveryNo } : next))
  }

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    // Only what was typed here: the scanner keeps reading behind the sheet, and a delivery
    // note QR read meanwhile must not be undone by the values the sheet opened with.
    const next = merged(values, touched)
    const dup = findDuplicateDelivery(existing, next, selfId)
    if (dup) {
      // The other receipt opens; step 1 stays put rather than start counting this one.
      onOpenExisting(dup.id)
      if (!inline) onDone()
      return
    }
    onChange(applyValues(draft, next))
    onDone()
  }

  const input = (f: FieldSpec) => (
    <label key={f.key} className={`${styles.field} ${f.wide ? styles.wide : ''}`}>
      <span>{f.label}</span>
      <input
        className={styles.input}
        type={f.type ?? 'text'}
        dir={f.ltr ? 'ltr' : 'auto'}
        autoComplete="off"
        max={f.key === 'businessDate' ? today : undefined}
        value={values[f.key]}
        list={f.key === 'supplier' ? suppliersId : undefined}
        onChange={(e) => change(f.key, e.target.value)}
      />
    </label>
  )
  const elsewhere = numberElsewhere(existing, merged(values, touched), selfId)
  const extrasFilled = values.supplyRequestNo !== '' || values.supplyOrderNo !== ''

  return (
    <form className={styles.form} onSubmit={submit}>
      {FIELDS.filter((f) => f.extra !== true).map(input)}
      {elsewhere ? (
        <p className={styles.elsewhere} role="status">
          {elsewhere}
        </p>
      ) : null}
      <datalist id={suppliersId}>
        {suppliers.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <details className={styles.extra} open={extrasFilled || undefined}>
        <summary>طلب إمداد وأمر توريد (اختياري)</summary>
        <div className={styles.extraFields}>
          {FIELDS.filter((f) => f.extra === true).map(input)}
        </div>
      </details>
      {inline ? (
        <div className={styles.footer}>
          <Button type="submit" variant="primary" size="main">
            {submitLabel}
          </Button>
        </div>
      ) : (
        <Button type="submit" variant="primary">
          {submitLabel}
        </Button>
      )}
    </form>
  )
}

/**
 * Step 1: the paper note's header, typed once. Every field can wait (a delivery-note QR fills its
 * number during counting), so "ابدأ العدّ" is always open.
 */
export function ReceiveHeaderStep(props: ReceiveHeaderProps & { readonly onStart: () => void }) {
  return (
    <div className={styles.step}>
      <p className={styles.lead}>
        اكتب بيانات إذن التسليم والفاتورة. اللي مش معاك دلوقتي تقدر تكمّله بعدين.
      </p>
      <HeaderForm {...props} inline submitLabel="ابدأ العدّ" onDone={props.onStart} />
    </div>
  )
}

/** During counting: the header as one line in the task bar; tapping it edits the fields in a sheet. */
export function ReceiveHeader(props: ReceiveHeaderProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <TaskBarChip onClick={() => setOpen(true)}>
        <span className={styles.hidden}>بيانات الإذن: </span>
        {summaryOf(props.draft).map((item, i) => {
          const empty = item.value === ''
          return (
            <Fragment key={item.label}>
              {i > 0 ? ' · ' : null}
              <span className={empty ? styles.missing : undefined}>
                {item.label === 'الشركة' && !empty ? null : `${item.label} `}
                <b>{empty ? '—' : <Bdi>{item.value}</Bdi>}</b>
              </span>
            </Fragment>
          )
        })}
      </TaskBarChip>
      <BottomSheet open={open} title="بيانات الإذن" onClose={() => setOpen(false)}>
        <HeaderForm {...props} submitLabel="حفظ" onDone={() => setOpen(false)} />
      </BottomSheet>
    </>
  )
}
