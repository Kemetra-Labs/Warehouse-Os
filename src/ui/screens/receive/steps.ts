import { docNo } from '../../../domain/itemLabel'

/** The four steps of a receipt, in order. */
export const RECEIVE_STEPS = ['البيانات', 'العدّ', 'المراجعة', 'الاعتماد'] as const

/** The task bar's title on every step: the delivery number once it is known. */
export const receiveTitle = (draft: { readonly deliveryNo: string }): string =>
  draft.deliveryNo.trim() === '' ? 'استلام' : `استلام · إذن ${docNo(draft.deliveryNo)}`
