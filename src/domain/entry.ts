/**
 * The journal (research: "one immutable entry per post"). Every posted receipt, issue batch,
 * return or adjustment, cancel and workbook import is one `entries/{id}` document, created once
 * and never changed. Its movements live inside it. Drafts live apart, in `drafts/{id}`, and a
 * draft is posted by creating the entry under the same id.
 *
 * Everything the screens read (movements, receipts and batches with their status, items with the
 * price in use) is projected from entries, drafts and items here, purely.
 */
import { cancelEntryId, type CancelPlan } from './cancel'
import { countBody, countMovements, latestLines, type CountDraft } from './count'
import { cairoToday, toMillis } from './dates'
import { toDraftDoc as issueDraftDoc, type IssueDraft, type IssuePostBatch } from './issue'
import { toDraftDoc as receiptDraftDoc, type PostBatch, type ReceiptDraft } from './receipt'
import {
  MOVEMENT_TYPES,
  type CountBody,
  type DraftDoc,
  type Entry,
  type EntryMovement,
  type IssueBatch,
  type IssueBody,
  type Item,
  type Movement,
  type NewEntry,
  type NewMovement,
  type Receipt,
  type ReceiptBody,
} from './types'

export interface EntryContext {
  readonly uid: string
  readonly deviceId: string
}

interface Planned {
  readonly id: string
  readonly data: NewMovement
}

const flat = (planned: readonly Planned[]): EntryMovement[] =>
  planned.map((m) => ({ id: m.id, ...m.data }))

const base = (
  kind: NewEntry['kind'],
  businessDate: string,
  movements: readonly Planned[],
  ctx: EntryContext,
): NewEntry => ({
  kind,
  businessDate,
  createdBy: ctx.uid,
  deviceId: ctx.deviceId,
  movements: flat(movements),
  receipt: null,
  issue: null,
  target: null,
  reason: null,
})

export function receiptBody(draft: ReceiptDraft): ReceiptBody {
  const {
    status: _s,
    postedAt: _p,
    cancelledAt: _c,
    cancelReason: _r,
    ...body
  } = receiptDraftDoc(draft)
  return body
}

/** A posted receipt: its header and lines frozen, one إضافة per counted line. */
export function receiptEntry(draft: ReceiptDraft, batch: PostBatch, ctx: EntryContext): NewEntry {
  return {
    ...base('receipt', draft.businessDate, batch.movements, ctx),
    receipt: receiptBody(draft),
  }
}

export function issueBody(draft: IssueDraft, patch?: IssuePostBatch['patch']): IssueBody {
  const {
    status: _s,
    postedAt: _p,
    cancelledAt: _c,
    cancelReason: _r,
    ...body
  } = issueDraftDoc(draft)
  if (!patch) return body
  const { status: _ps, ...snapshot } = patch
  return { ...body, ...snapshot, requested: [...snapshot.requested] }
}

/** A posted issue batch: its permits and lines, with the prices and values of the moment. */
export function issueEntry(draft: IssueDraft, batch: IssuePostBatch, ctx: EntryContext): NewEntry {
  return {
    ...base('issue', draft.businessDate, batch.movements, ctx),
    issue: issueBody(draft, batch.patch),
  }
}

/** A return or an adjustment: one movement, under the entry's own id. */
export function manualEntry(id: string, movement: NewMovement): NewEntry {
  return base('manual', movement.businessDate, [{ id, data: movement }], {
    uid: movement.createdBy,
    deviceId: movement.deviceId,
  })
}

/** The cancel of a posted document: its reversals, under `cancel-{docId}`. */
export function cancelEntry(
  docId: string,
  plan: CancelPlan,
  today: string,
  ctx: EntryContext,
): { readonly id: string; readonly entry: NewEntry } {
  return {
    id: cancelEntryId(docId),
    entry: { ...base('cancel', today, plan.reversals, ctx), target: docId, reason: plan.reason },
  }
}

/** A posted stock count: what was counted, and one تسوية per difference (maybe none). */
export function countEntry(
  id: string,
  draft: CountDraft,
  today: string,
  ctx: EntryContext,
): NewEntry {
  const body = countBody(draft, today)
  return {
    ...base('count', body.businessDate, countMovements(body, { id, ...ctx }), ctx),
    count: body,
  }
}

/** One chunk of the workbook import. */
export function importEntry(
  movements: readonly Planned[],
  today: string,
  ctx: EntryContext,
): NewEntry {
  return base('import', today, movements, ctx)
}

// ---------------------------------------------------------------- projection

export type StoredEntry = Entry & { readonly id: string }
export type StoredDraft = DraftDoc & { readonly id: string }
export type MovementRow = Movement & { readonly id: string }
export type ReceiptRow = Receipt & { readonly id: string }
export type IssueRow = IssueBatch & { readonly id: string }

/** A stock count as the screens read it, whatever its status. */
export type CountRow = CountBody & {
  readonly id: string
  readonly status: Receipt['status']
  readonly postedAt: object | null
  readonly cancelledAt: object | null
  readonly cancelReason: string | null
}

export interface ProjectInput {
  readonly items: readonly Item[]
  readonly entries: readonly StoredEntry[]
  readonly drafts: readonly StoredDraft[]
}

export interface Projection {
  /** Items with `priceMinor` set to the price in use (see `pricesInUse`). */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly ReceiptRow[]
  readonly issueBatches: readonly IssueRow[]
  readonly counts: readonly CountRow[]
}

/** When an entry was posted: the original time for a restored one. */
export const postedAtOf = (e: Pick<Entry, 'postedAt' | 'originalPostedAt'>): object =>
  e.originalPostedAt ?? e.postedAt

interface Stamp {
  readonly day: string
  readonly ms: number
}

const later = (a: Stamp, b: Stamp): boolean => (a.day === b.day ? a.ms > b.ms : a.day > b.day)

interface Purchase extends Stamp {
  readonly price: number
  readonly receiptId: string | null
}

/** The latest non-cancelled purchase of each item, by business date and then posting time. */
export function lastPurchases(movements: readonly MovementRow[]): Map<string, Purchase> {
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  const bought = new Map<string, Purchase>()
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ADD || m.source.kind !== 'receipt' || reversed.has(m.id)) continue
    const stamp = {
      day: m.businessDate,
      ms: toMillis(m.postedAt),
      price: m.priceMinor,
      receiptId: m.source.id,
    }
    const known = bought.get(m.itemCode)
    if (!known || later(stamp, known)) bought.set(m.itemCode, stamp)
  }
  return bought
}

/**
 * The price in use per item: the latest non-cancelled purchase (by business date, then posting
 * time), unless the price was set by hand after it. With neither, the item's own price.
 */
export function pricesInUse(
  items: readonly Item[],
  movements: readonly MovementRow[],
): Map<string, number> {
  const bought = lastPurchases(movements)
  const out = new Map<string, number>()
  for (const item of items) {
    const purchase = bought.get(item.code)
    const setMs = toMillis(item.priceSetAt)
    const manual = setMs > 0 ? { day: cairoToday(new Date(setMs)), ms: setMs } : null
    const usePurchase = purchase !== undefined && (manual === null || later(purchase, manual))
    out.set(item.code, usePurchase ? purchase.price : item.priceMinor)
  }
  return out
}

/** Pure: entries + drafts + items -> what the app reads. */
export function project(input: ProjectInput): Projection {
  const { entries, drafts } = input
  const posted = new Set(entries.map((e) => e.id))
  const cancels = new Map<string, StoredEntry>()
  for (const e of entries) if (e.kind === 'cancel' && e.target !== null) cancels.set(e.target, e)

  const movements: MovementRow[] = entries.flatMap((e) => {
    const postedAt = postedAtOf(e)
    return e.movements.map((m) => ({ ...m, postedAt }))
  })

  const statusOf = (e: StoredEntry) => {
    const cancel = cancels.get(e.id)
    return {
      id: e.id,
      status: cancel ? ('cancelled' as const) : ('posted' as const),
      postedAt: postedAtOf(e),
      cancelledAt: cancel ? postedAtOf(cancel) : null,
      cancelReason: cancel ? cancel.reason : null,
    }
  }

  const receipts: ReceiptRow[] = [
    ...entries.flatMap((e) =>
      e.kind === 'receipt' && e.receipt ? [{ ...e.receipt, ...statusOf(e) }] : [],
    ),
    ...drafts.flatMap((d) => {
      if (d.kind !== 'receipt' || posted.has(d.id)) return []
      const { kind: _k, ...doc } = d
      return [doc]
    }),
  ]

  const issueBatches: IssueRow[] = [
    ...entries.flatMap((e) =>
      e.kind === 'issue' && e.issue ? [{ ...e.issue, ...statusOf(e) }] : [],
    ),
    ...drafts.flatMap((d) => {
      if (d.kind !== 'issue' || posted.has(d.id)) return []
      const { kind: _k, ...doc } = d
      return [doc]
    }),
  ]

  const counts: CountRow[] = [
    ...entries.flatMap((e) =>
      e.kind === 'count' && e.count ? [{ ...e.count, ...statusOf(e) }] : [],
    ),
    ...drafts.flatMap((d) => {
      if (d.kind !== 'count' || posted.has(d.id)) return []
      const { kind: _k, ...doc } = d
      const lines = latestLines(Object.values(doc.lines).flatMap((l) => Object.values(l)))
      return [{ ...doc, lines, postedAt: null, cancelledAt: null, cancelReason: null }]
    }),
  ]

  const prices = pricesInUse(input.items, movements)
  const items = input.items.map((i) => {
    const price = prices.get(i.code) ?? i.priceMinor
    return price === i.priceMinor ? i : { ...i, priceMinor: price }
  })

  return { items, movements, receipts, issueBatches, counts }
}
