/**
 * تتبّع تشغيلة: for a recall. Batches are recorded at receiving only, so this says when a batch came
 * and from whom, the most of it that can still be on the shelf, and every issue it could have left
 * with. It cannot say which of those took it, and where the journal cannot know, it says so: in a
 * recall a false "none left" does more harm than one box too many looked at.
 */
import { toMillis } from './dates'
import type { IssueRow, MovementRow } from './entry'
import { effect } from './ledger'
import { normalizeDigits } from './search'
import { MOVEMENT_TYPES, type Item } from './types'
import { isLoan, lentBatches } from './loan'
import { isSupplierReturn, returnedToCompany } from './supplierReturn'

export interface TracedReceipt {
  readonly id: string
  readonly day: string
  readonly qty: number
  readonly supplier: string
  /** Not counted as received, but the boxes may have been here. */
  readonly cancelled: boolean
  readonly movement: MovementRow
}

export interface TracedIssue {
  readonly batchId: string
  readonly number: number
  readonly day: string
  readonly rep: string
  readonly permits: readonly string[]
  /** Pieces of the item that went out, and those recorded as brought back to the batch. */
  readonly issued: number
  readonly returned: number
  /** Before the batch was recorded, but below zero: the boxes may have been here, not yet entered. */
  readonly beforeReceipt: boolean
}

export interface BatchTrace {
  readonly item: Item
  readonly batchNo: string
  readonly expiries: readonly string[]
  readonly receipts: readonly TracedReceipt[]
  readonly received: number
  readonly balance: number
  /** Never more than was received, or than is left of the item. Null when the books cannot say. */
  readonly atMost: number | null
  /** Pieces of the item that came in without a batch number: some may be of this one. */
  readonly unnumbered: number
  /** Issues it could have left with, the newest first. */
  readonly issues: readonly TracedIssue[]
  /** Pieces issued since then that no document here tells of: they came with the workbook. */
  readonly importedIssues: number
  /** Of this batch, sent back to the company on a permit. */
  readonly sentBack: number
  /** Of the item, sent back with no batch written on the permit. */
  readonly sentBackUnnamed: number
  /** Of this batch, surely still with another hospital that borrowed it. */
  readonly lent: number
  /** Pieces that adjustments and counts took off since then: gone with no issue behind them. */
  readonly writtenOff: number
}

/** As it is compared: Arabic digits, letter case, spaces, invisible marks and kinds of dash do not matter. */
export const batchKey = (text: string): string =>
  normalizeDigits(text)
    .replace(/[\s\p{Cf}]/gu, '')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .toUpperCase()

/** Letters and digits alone: LOT-7A and LOT7A look alike, but only a person can say they are one. */
const looseKey = (text: string): string => batchKey(text).replace(/[^\p{L}\p{N}]/gu, '')

/** Every batch number received, cancelled receipts too, as it was first written. */
export function knownBatches(movements: readonly MovementRow[]): string[] {
  const out = new Map<string, string>()
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ADD || m.batchNo === null) continue
    const key = batchKey(m.batchNo)
    if (key !== '' && !out.has(key)) out.set(key, m.batchNo.trim())
  }
  return [...out.values()].sort((a, b) => a.localeCompare(b))
}

/** Known numbers that differ from this one in punctuation only. */
export function similarBatches(batchNo: string, known: readonly string[]): string[] {
  const loose = looseKey(batchNo)
  if (loose === '') return []
  return known.filter((b) => looseKey(b) === loose && batchKey(b) !== batchKey(batchNo))
}

export interface TraceInput {
  readonly batchNo: string
  readonly rows: readonly { readonly item: Item; readonly balance: number }[]
  readonly movements: readonly MovementRow[]
  readonly issueBatches: readonly IssueRow[]
}

const inOrder = (a: MovementRow, b: MovementRow): number =>
  a.businessDate.localeCompare(b.businessDate) || toMillis(a.postedAt) - toMillis(b.postedAt)

const total = (movements: readonly MovementRow[]): number =>
  movements.reduce((n, m) => n + Math.abs(m.qty), 0)

/** The batches that took the item below zero, or said why they did. */
function belowZero(own: readonly MovementRow[], docs: ReadonlyMap<string, IssueRow>): Set<string> {
  const out = new Set<string>()
  let balance = 0
  for (const m of [...own].sort(inOrder)) {
    balance += effect(m)
    if (m.type !== MOVEMENT_TYPES.ISSUE || m.source.id === null) continue
    const line = docs
      .get(m.source.id)
      ?.issued.find((l) => l.itemCode === m.itemCode && (l.negativeReason ?? '').trim() !== '')
    if (balance < 0 || line) out.add(m.source.id)
  }
  return out
}

/** One trace per item that came under this batch number. */
export function traceBatch(input: TraceInput): BatchTrace[] {
  const key = batchKey(input.batchNo)
  if (key === '') return []
  const reversed = new Set(input.movements.flatMap((m) => (m.reverses === null ? [] : m.reverses)))
  const docs = new Map(input.issueBatches.map((b) => [b.id, b]))
  return input.rows.flatMap(({ item, balance }): BatchTrace[] => {
    const all = input.movements.filter((m) => m.itemCode === item.code && m.reverses === null)
    const own = all.filter((m) => !reversed.has(m.id))
    const came = all
      .filter(
        (m) => m.type === MOVEMENT_TYPES.ADD && m.batchNo !== null && batchKey(m.batchNo) === key,
      )
      .sort(inOrder)
    const first = came[0]
    if (!first) return []
    const since = first.businessDate
    const received = total(came.filter((m) => !reversed.has(m.id)))
    const short = belowZero(own, docs)

    const taken = new Map<string, { issued: number; returned: number }>()
    for (const m of own) {
      if (m.source.id === null || !docs.has(m.source.id)) continue
      const sums = taken.get(m.source.id) ?? { issued: 0, returned: 0 }
      if (m.type === MOVEMENT_TYPES.ISSUE) sums.issued += m.qty
      if (m.type === MOVEMENT_TYPES.RETURN) sums.returned += m.qty
      taken.set(m.source.id, sums)
    }
    const issues = [...taken].flatMap(([id, sums]): TracedIssue[] => {
      const doc = docs.get(id)
      if (!doc || sums.issued === 0) return []
      const beforeReceipt = doc.businessDate < since
      if (beforeReceipt && !short.has(id)) return []
      return [
        {
          batchId: id,
          number: doc.number,
          day: doc.businessDate,
          rep: doc.rep,
          permits: doc.permits,
          ...sums,
          beforeReceipt,
        },
      ]
    })
    const later = own.filter((m) => m.businessDate >= since)
    const back = returnedToCompany(own)
    // One that names the batch counts whatever its day: a return can be dated before the receipt
    // was written down.
    const named = back.filter((m) => batchKey(m.batchNo ?? '') === key)
    const lent = lentBatches(own)
      .filter((b) => batchKey(b.batchNo) === key)
      .reduce((n, b) => n + b.qty, 0)
    return [
      {
        item,
        batchNo: first.batchNo?.trim() ?? input.batchNo,
        expiries: [...new Set(came.flatMap((m) => (m.expiry === null ? [] : [m.expiry])))].sort(),
        receipts: came.map((m) => ({
          id: m.id,
          day: m.businessDate,
          qty: m.qty,
          supplier: m.supplier ?? '',
          cancelled: reversed.has(m.id),
          movement: m,
        })),
        received,
        balance,
        atMost:
          balance < 0 || received === 0
            ? null
            : Math.max(0, Math.min(received - total(named) - lent, balance)),
        unnumbered: total(
          own.filter(
            (m) =>
              m.type !== MOVEMENT_TYPES.RETURN && effect(m) > 0 && batchKey(m.batchNo ?? '') === '',
          ),
        ),
        importedIssues: total(
          later.filter((m) => m.type === MOVEMENT_TYPES.ISSUE && m.source.kind === 'import'),
        ),
        writtenOff: total(
          later.filter(
            (m) =>
              m.type === MOVEMENT_TYPES.ADJUST && m.qty < 0 && !isSupplierReturn(m) && !isLoan(m),
          ),
        ),
        sentBack: total(named),
        lent,
        sentBackUnnamed: total(
          back.filter((m) => m.businessDate >= since && batchKey(m.batchNo ?? '') === ''),
        ),
        issues: issues.sort((a, b) => b.day.localeCompare(a.day) || b.number - a.number),
      },
    ]
  })
}
