import type { ManualInput, ManualKind, ManualProblem } from '../../domain/adjust'
import { suggestSettlement } from '../../domain/adjust'
import { parseQtyInput } from '../../domain/fieldInput'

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

export const SETTLEMENT_REASON = 'تسوية رصيد سالب'

/**
 * The form as it opens. An item below zero opens as the adjustment that brings it to 0;
 * any other item opens as an empty return. A batch is written at receiving only, so the form asks
 * for none.
 */
export function initialForm(balance: number, today: string): AdjustFormState {
  const base: AdjustFormState = {
    kind: 'return',
    direction: 'up',
    qtyText: '',
    reason: '',
    businessDate: today,
  }
  const settlement = suggestSettlement(balance)
  if (settlement === null) return base
  return {
    ...base,
    kind: 'adjust',
    qtyText: String(settlement.qty),
    reason: SETTLEMENT_REASON,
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
