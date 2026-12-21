import type { Item } from './types'

const STOPPED = 'الصنف ده موقوف. مينفعش يتصرف.'

/**
 * Why an item cannot be put on an issue batch, in Arabic; null when it can. A quantity beyond the
 * stock is not a reason: the batch row shows what is short and offers a substitute or a reason.
 */
export function pickProblem(item: Pick<Item, 'active'>): string | null {
  return item.active ? null : STOPPED
}
