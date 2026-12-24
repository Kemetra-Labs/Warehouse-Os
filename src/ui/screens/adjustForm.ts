import type { ManualInput, ManualKind, ManualProblem } from '../../domain/adjust'
import { parseQtyInput } from '../../domain/fieldInput'
import { MOVEMENT_TYPES, type NewMovement } from '../../domain/types'

export type Direction = 'up' | 'down'

/** What the adjust form holds while it is edited. Quantities stay text until they are saved. */
export interface AdjustFormState {
  readonly kind: ManualKind
  readonly direction: Direction
  readonly qtyText: string
  readonly reason: string
  /** `YYYY-MM-DD`. */
  readonly businessDate: string
}

/** The form as it opens: an empty return. A batch is written at receiving only, so none is asked. */
export const initialForm = (today: string): AdjustFormState => ({
  kind: 'return',
  direction: 'up',
  qtyText: '',
  reason: '',
  businessDate: today,
})

/** The form that writes this movement again. */
export const formOfMovement = (
  m: Pick<NewMovement, 'type' | 'qty' | 'reason' | 'businessDate'>,
): AdjustFormState => ({
  kind: m.type === MOVEMENT_TYPES.RETURN ? 'return' : 'adjust',
  direction: m.qty < 0 ? 'down' : 'up',
  qtyText: String(Math.abs(m.qty)),
  reason: m.reason ?? '',
  businessDate: m.businessDate,
})

/** What was counted on the shelf of an item that the book has below zero. */
export interface ShelfCount {
  readonly shelfText: string
  /** What the user knows of the reason; may be empty. */
  readonly note: string
  /** The balance and the movements it was made of when the number was typed. */
  readonly book: { readonly balance: number; readonly moves: number }
}

/** The adjustment that makes the book agree with the shelf. The reason keeps the number counted. */
export function shelfForm(count: ShelfCount, today: string): AdjustFormState {
  const shelf = count.shelfText.trim() === '' ? null : parseQtyInput(count.shelfText)
  const note = count.note.trim()
  return {
    kind: 'adjust',
    direction: 'up',
    qtyText: shelf === null ? '-' : String(shelf - count.book.balance),
    reason: `عدّ الرف: ${shelf ?? ''}${note === '' ? '' : ` · ${note}`}`,
    businessDate: today,
  }
}

export interface FormTarget {
  readonly itemCode: string
  readonly priceMinor: number
}

export type FormResult =
  | { readonly ok: true; readonly input: ManualInput }
  | { readonly ok: false; readonly problems: readonly ManualProblem[] }

const problem = (code: ManualProblem['code'], message: string): ManualProblem => ({ code, message })

/** The movement the form describes, or what is wrong with it. The domain validates the rest. */
export function toManualInput(form: AdjustFormState, target: FormTarget): FormResult {
  const qty = parseQtyInput(form.qtyText)
  if (qty === null) return { ok: false, problems: [problem('qty', 'اكتب الكمية أرقام بس.')] }
  const signed = form.kind === 'adjust' && form.direction === 'down' ? -qty : qty
  return {
    ok: true,
    input: {
      kind: form.kind,
      itemCode: target.itemCode,
      qty: signed,
      batchNo: null,
      expiry: null,
      priceMinor: target.priceMinor,
      reason: form.reason,
      businessDate: form.businessDate,
    },
  }
}
