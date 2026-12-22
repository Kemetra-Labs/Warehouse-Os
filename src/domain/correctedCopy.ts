import type { IssueDraft } from './issue'
import { addRequested, addSubstitute, issueNegative } from './issueEdit'
import type { StockView } from './issueStock'
import type { ReceiptDraft } from './receipt'
import type { Item } from './types'

type Priced = Pick<Item, 'code' | 'priceMinor'>

/**
 * A cancelled batch as a new draft: the same representative, permits and items, under the number
 * and day of `blank`. What is issued is worked out again on the stock of now, so a substitute or
 * a reason comes back only where the item is still short.
 */
export function correctedIssue(
  cancelled: IssueDraft,
  blank: IssueDraft,
  items: readonly Priced[],
  stock: StockView,
): IssueDraft {
  let draft: IssueDraft = { ...blank, rep: cancelled.rep, permits: cancelled.permits }
  for (const line of cancelled.requested) {
    const priceMinor = items.find((i) => i.code === line.itemCode)?.priceMinor ?? line.priceMinor
    draft = addRequested(draft, { code: line.itemCode, priceMinor }, line.qty, stock)
  }
  for (const line of cancelled.issued) {
    if (line.forItemCode !== null) {
      draft = addSubstitute(draft, line.forItemCode, line.itemCode, line.qty, stock)
    }
  }
  for (const line of cancelled.issued) {
    if (line.forItemCode === null && line.negativeReason !== null) {
      draft = issueNegative(draft, line.itemCode, line.negativeReason, stock)
    }
  }
  return draft
}

/**
 * A cancelled receipt as a new draft, dated `today` (the cancel took the goods out on its own
 * day). The previous price of each line is read again: the cancel may have brought it back.
 */
export function correctedReceipt(
  cancelled: ReceiptDraft,
  today: string,
  items: readonly Priced[],
): ReceiptDraft {
  const lines = cancelled.lines.map((line) => {
    const item = items.find((i) => i.code === line.itemCode)
    return item ? { ...line, prevPriceMinor: item.priceMinor } : { ...line }
  })
  return { ...cancelled, businessDate: today, lines }
}
