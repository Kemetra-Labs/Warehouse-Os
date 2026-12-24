import { useState } from 'react'
import type { IssueDraft } from '../../domain/issue'
import { addRequested } from '../../domain/issueEdit'
import { pickProblem } from '../../domain/issueRequest'
import type { StockView } from '../../domain/issueStock'
import { interpretClass, interpretScan } from '../../domain/receiveScan'
import { isBarcode, type SearchClass } from '../../domain/search'
import type { Item } from '../../domain/types'
import type { ScanCode, ScanFeedback } from '../../scan/types'

export interface IssueRequestInput {
  readonly draft: IssueDraft
  readonly items: readonly Item[]
  readonly stock: StockView
  readonly onChange: (draft: IssueDraft) => void
  /** The quantity is typed right after the item (the laptop's keyboard). */
  readonly typing?: boolean
}

export interface IssueRequestFlow {
  readonly notice: string | null
  /** Items to choose from after an ambiguous search; null when no choice is open. */
  readonly choices: readonly Item[] | null
  /** The item added or counted last: its card is marked and brought into view. */
  readonly lastAdded: string | null
  /** The item just asked for by hand: its quantity is typed next. A new object each time. */
  readonly typed: { readonly code: string } | null
  /** Items whose quantity field holds text that is not a whole number. */
  readonly badQty: ReadonlySet<string>
  onSearch(cls: SearchClass): void
  /**
   * A camera read: one more piece of its item. `busy` is why it cannot be used right now (a
   * quantity half typed); the read is refused and the words are shown.
   */
  onScan(code: ScanCode, busy: string | null): ScanFeedback
  /** What is in the search field now, on every keystroke. */
  onSearchText(text: string): void
  /** Adds one piece of the item to the batch (one more when it is already there). */
  pick(item: Item): void
  /** The quantity field of an item now holds a whole number (true) or text that is not one. */
  setQtyValid(itemCode: string, valid: boolean): void
  closeChoices(): void
}

const notFound = (query: string): string => `مفيش صنف بالرقم أو الاسم ده (${query})`

const SCANNED_UNKNOWN = 'الباركود ده مش متسجل على صنف. دوّر على الصنف بالاسم أو الصفحة.'
const SCANNED_QR = 'ده كود إذن تسليم، مش كود صنف.'

/**
 * Adding items on the issue screen. A picked item goes on the batch at once, one piece, with its
 * own stepper: nothing waits in an "open line" to join later. The same item again counts one more
 * (FR-041: a second permit adds to the same line).
 */
export function useIssueRequest(input: IssueRequestInput): IssueRequestFlow {
  const { draft, items, stock, onChange } = input
  const [notice, setNotice] = useState<string | null>(null)
  const [choices, setChoices] = useState<readonly Item[] | null>(null)
  const [lastAdded, setLastAdded] = useState<string | null>(null)
  const [typed, setTyped] = useState<{ readonly code: string } | null>(null)
  const [badQty, setBadQty] = useState<ReadonlySet<string>>(new Set())

  const setQtyValid = (itemCode: string, valid: boolean): void =>
    setBadQty((current) => {
      if (current.has(itemCode) === !valid) return current
      const next = new Set(current)
      if (valid) next.delete(itemCode)
      else next.add(itemCode)
      return next
    })

  const add = (item: Item): boolean => {
    // A stopped item is refused here, with the same words as everywhere else.
    const problem = pickProblem(item)
    if (problem !== null) {
      setNotice(problem)
      return false
    }
    setNotice(null)
    onChange(addRequested(draft, item, 1, stock))
    setLastAdded(item.code)
    // The new count takes the place of what was left half typed in its field.
    setQtyValid(item.code, true)
    return true
  }
  const pick = (item: Item): void => {
    const had = draft.requested.find((r) => r.itemCode === item.code)?.qty
    if (!add(item) || input.typing !== true) return
    setTyped({ code: item.code })
    // What is typed next takes the place of the count, so a second permit is told what is there.
    if (had !== undefined) setNotice(`الصنف ده كان مطلوب منه ${had}. اكتب الإجمالي الجديد.`)
  }

  return {
    notice,
    choices,
    lastAdded,
    typed,
    badQty,
    onSearch(cls) {
      const outcome = interpretClass(items, cls, 'typed')
      // A handheld reader types a barcode and Enter: the next one must not land in a quantity.
      if (outcome.kind === 'item') {
        return isBarcode(cls) ? void add(outcome.item) : pick(outcome.item)
      }
      if (outcome.kind === 'choose') return setChoices(outcome.items)
      if (outcome.kind === 'qr') return
      setNotice(notFound(outcome.kind === 'not-found' ? outcome.query : outcome.gtin))
    },
    onScan(code, busy) {
      if (busy !== null) {
        setNotice(busy)
        return 'blocked'
      }
      const outcome = interpretScan(items, code)
      if (outcome.kind === 'item') return add(outcome.item) ? 'known' : 'blocked'
      if (outcome.kind === 'choose') {
        setNotice(null)
        setChoices(outcome.items)
        return 'blocked'
      }
      setNotice(outcome.kind === 'qr' ? SCANNED_QR : SCANNED_UNKNOWN)
      return 'unknown'
    },
    // Typing the next search ends what was said about the last one; an emptied field says nothing.
    onSearchText: (text) => (text === '' ? undefined : setNotice(null)),
    pick,
    setQtyValid,
    closeChoices: () => setChoices(null),
  }
}
