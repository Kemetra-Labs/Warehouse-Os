/**
 * Why the server refused a document, and what can be done about it. The server only says "no": the
 * reason is worked out from what its rules ask for and what this device knows of the store. Pure.
 */
import { cancelEntryId } from '../domain/cancel'
import { toMillis } from '../domain/dates'
import type { StoredDraft, StoredEntry } from '../domain/entry'
import { loanSide } from '../domain/loan'
import { isSupplierReturn } from '../domain/supplierReturn'
import { countedLines, latestLines } from '../domain/count'
import { returnsOfBatch } from '../domain/returns'
import { entrySchema, MOVEMENT_TYPES, type NewEntry } from '../domain/types'
import { sameContent } from './entryMatch'
import type { OutboxEntry } from './outbox'
import { codesIn, CONFLICT_MESSAGE, payloadOf, wasUnanswered, type EntryPayload } from './post'

/** What the rules allow in one entry. */
const MAX_LINES = 500
const MAX_REASON = 500

/** What this device knows of the store now. */
export interface StoreView {
  /** Who is signed in. */
  readonly uid: string | null
  readonly entries: readonly Pick<StoredEntry, 'id' | 'kind' | 'movements' | 'postedAt'>[]
  readonly drafts: readonly StoredDraft[]
}

export type RefusalCause =
  /** The server holds it with other content. */
  | 'conflict'
  /** It cannot be read back. */
  | 'unreadable'
  /** The network went before the answer, or the server has it by now. */
  | 'unsure'
  | 'signed-out'
  /** Another account wrote it. */
  | 'account'
  /** What it cancels, or what it came back from, is not on the server. */
  | 'no-target'
  /** Its document changed since: sent as it is, the stock would come out wrong. */
  | 'stale'
  | 'too-large'
  | 'long-reason'
  /** A field the rules or the app cannot take. */
  | 'invalid'
  /** Nothing wrong is seen in it: most likely rules older than the app. */
  | 'rules'
  | 'other'

/**
 * The draft a document was posted from: gone, as it was refused, or edited since (it can also lack
 * what was typed in the last moment before posting).
 */
export type DraftState = 'none' | 'same' | 'edited'

export type Fix =
  /** Edit the document and post it again under its own id. */
  | { readonly kind: 'draft'; readonly path: string; readonly draft: DraftState }
  /** Fill the return or adjustment form with it; saved, it takes its place. */
  | { readonly kind: 'form'; readonly path: string }
  /** Open the document it belongs to, and do it again from there. */
  | { readonly kind: 'open'; readonly path: string }

export interface Refusal {
  readonly cause: RefusalCause
  /** Sending the same content again can work, and loses nothing newer. */
  readonly canRetry: boolean
  /** The server has this document: it can be asked about, not cancelled. */
  readonly onServer: boolean
  readonly fix: Fix | null
}

const SCREENS: Readonly<Record<string, string>> = {
  receipt: '/receive',
  issue: '/issue',
  count: '/count',
}

function draftState(id: string, entry: NewEntry, drafts: readonly StoredDraft[]): DraftState {
  const draft = drafts.find((d) => d.id === id)
  if (!draft) return 'none'
  let same = false
  if (draft.kind === 'receipt' && entry.receipt) {
    const { id: _i, kind: _k, status: _s, postedAt: _p, cancelledAt: _c, ...rest } = draft
    const { cancelReason: _r, ...body } = rest
    same = sameContent(body, entry.receipt)
  } else if (draft.kind === 'issue' && entry.issue) {
    // Prices and values are set at the moment of posting: they are not what was typed.
    const typed = (
      b: Pick<typeof draft, 'number' | 'rep' | 'businessDate' | 'permits'> & {
        readonly requested: readonly { readonly itemCode: string; readonly qty: number }[]
        readonly issued: readonly object[]
      },
    ): unknown => [
      b.number,
      b.rep,
      b.businessDate,
      b.permits,
      b.requested.map((r) => [r.itemCode, r.qty]),
      b.issued,
    ]
    same = sameContent(typed(draft), typed(entry.issue))
  } else if (draft.kind === 'count' && entry.count) {
    const typed = (lines: Parameters<typeof countedLines>[0]): unknown =>
      countedLines(lines)
        .map((l) => `${l.itemCode} ${l.countedQty} ${l.countedAtMs}`)
        .sort()
    const all = Object.values(draft.lines).flatMap((l) => Object.values(l))
    same = sameContent(typed(latestLines(all)), typed(entry.count.lines))
  }
  return same ? 'same' : 'edited'
}

/** The document that a cancel or a return belongs to, when it names one. */
function targetOf({ entry }: EntryPayload): string | null {
  if (entry.kind === 'cancel') return entry.target
  const m = entry.movements[0]
  if (entry.kind !== 'manual' || m?.type !== MOVEMENT_TYPES.RETURN) return null
  return m.source.id
}

function fixOf(payload: EntryPayload, store: StoreView): Fix | null {
  const { id, entry } = payload
  const screen = SCREENS[entry.kind]
  if (screen) {
    const draft = draftState(id, entry, store.drafts)
    return { kind: 'draft', path: `${screen}/${id}`, draft }
  }
  const target = targetOf(payload)
  if (target !== null) {
    const held = store.entries.find((e) => e.id === target)
    const at = held && SCREENS[held.kind]
    return at ? { kind: 'open', path: `${at}/${target}` } : null
  }
  const m = entry.movements[0]
  if (entry.kind !== 'manual' || !m) return null
  if (m.source.id === null && m.reverses === null) {
    return { kind: 'form', path: `/items/${m.itemCode}/adjust?fix=${encodeURIComponent(id)}` }
  }
  // A line of a permit: its page exists once one of its lines is on the server.
  const permit = m.source.id
  if (permit === null || !store.entries.some((e) => e.movements[0]?.source.id === permit)) {
    return null
  }
  if (isSupplierReturn(m)) return { kind: 'open', path: `/company-return/${permit}` }
  return loanSide(permit) ? { kind: 'open', path: `/loans/${permit}` } : null
}

/** The start of the ids of the lines of one permit, or of one payback. */
const lineGroup = (id: string): string => id.replace(/-L?\d+$/, '')

/**
 * Whether what a refused cancel, return or permit line was worked out from has moved on. It holds
 * quantities, not a wish: a return sent after its batch was cancelled puts the pieces back twice.
 */
function isStale(row: OutboxEntry, payload: EntryPayload, store: StoreView): boolean {
  const { entry } = payload
  const own = entry.movements[0]
  const all = store.entries.flatMap((e) => e.movements)
  const target = targetOf(payload)
  if (entry.kind === 'cancel' && target !== null) {
    const written = store.entries.find((e) => e.id === target)?.movements ?? []
    const now = [...written, ...returnsOfBatch(all, target)].map((m) => m.id).sort()
    return !sameContent(now, entry.movements.map((m) => m.reverses).sort())
  }
  if (entry.kind !== 'manual' || !own) return false
  if (target !== null) {
    if (store.entries.some((e) => e.id === cancelEntryId(target))) return true
    // `ret-{movement}-{returned before}-{quantity}`
    const [, prefix, before] = /^(.*-)(\d+)-\d+$/.exec(row.id) ?? []
    if (prefix === undefined) return false
    const back = returnsOfBatch(all, target).filter((m) => m.id.startsWith(prefix))
    return back.reduce((n, m) => n + m.qty, 0) !== Number(before)
  }
  const since = (e: StoreView['entries'][number]): boolean => toMillis(e.postedAt) > row.createdAt
  const source = own.source.id
  if (source === null) {
    // A count of the shelf, written as a difference from the balance of that moment.
    const counted = own.reason?.startsWith('عدّ الرف') ?? false
    const moved = (e: StoreView['entries'][number]): boolean =>
      since(e) && e.movements.some((m) => m.itemCode === own.itemCode)
    return counted && store.entries.some(moved)
  }
  const group = lineGroup(row.id)
  if (all.some((m) => m.reverses !== null && lineGroup(m.reverses) === group)) return true
  const isPayback = own.id.startsWith(`${source}-B-`)
  const undoesLoan = own.reverses !== null && loanSide(source) !== null
  if (!isPayback && !undoesLoan) return false
  return store.entries.some(
    (e) => since(e) && e.movements[0]?.source.id === source && lineGroup(e.id) !== group,
  )
}

function causeOf(row: OutboxEntry, payload: EntryPayload | null, store: StoreView): RefusalCause {
  if (row.error?.includes(CONFLICT_MESSAGE)) return 'conflict'
  if (!payload) return 'unreadable'
  const { entry } = payload
  if (store.entries.some((e) => e.id === row.id)) return 'unsure'
  if (store.uid !== null && entry.createdBy !== store.uid) return 'account'
  const target = targetOf(payload)
  if (target !== null && !store.entries.some((e) => e.id === target)) return 'no-target'
  if (isStale(row, payload, store)) return 'stale'
  if (wasUnanswered(row.error)) return 'unsure'
  const body = entry.receipt ?? entry.count
  const sizes = [
    entry.movements.length,
    body?.lines.length ?? 0,
    entry.issue?.requested.length ?? 0,
    entry.issue?.issued.length ?? 0,
  ]
  if (sizes.some((n) => n > MAX_LINES)) return 'too-large'
  if (entry.kind === 'cancel' && (entry.reason?.length ?? 0) > MAX_REASON) return 'long-reason'
  if (!entrySchema.safeParse({ ...entry, postedAt: new Date(0) }).success) return 'invalid'
  const codes = codesIn(row.error)
  if (codes.includes('unauthenticated')) return 'signed-out'
  return codes.includes('permission-denied') ? 'rules' : 'other'
}

const RETRIED: ReadonlySet<RefusalCause> = new Set(['unsure', 'signed-out', 'rules', 'other'])

export function explainRefusal(row: OutboxEntry, store: StoreView): Refusal {
  const payload = payloadOf(row)
  const cause = causeOf(row, payload, store)
  const landed = store.entries.some((e) => e.id === row.id)
  const fix = payload && !landed && cause !== 'conflict' ? fixOf(payload, store) : null
  // Sending the refused content would also delete the draft, with what was corrected in it.
  const edited = fix?.kind === 'draft' && fix.draft === 'edited'
  // A count is a difference from the balance of its moment: it goes through its review again.
  const recount = fix?.kind === 'draft' && payload?.entry.kind === 'count'
  return {
    cause,
    canRetry: RETRIED.has(cause) && !edited && !recount,
    onServer: landed,
    fix,
  }
}

/** The lines of one permit are entries of their own, `{permit}-L{n}`: what names the permit. */
function permitKey(row: OutboxEntry): string | null {
  const m = payloadOf(row)?.entry
  if (m?.kind !== 'manual') return null
  const source = m.movements[0]?.source.id ?? ''
  const isPermit = isSupplierReturn({ source: { kind: 'manual', id: source } }) || loanSide(source)
  return isPermit ? lineGroup(row.id) : null
}

/** The refused entry `id`, with the other refused lines of its permit: they go together. */
export function refusedTogether(rows: readonly OutboxEntry[], id: string): OutboxEntry[] {
  const row = rows.find((r) => r.id === id)
  if (!row) return []
  const key = permitKey(row)
  if (key === null) return [row]
  return rows.filter((r) => r.status === 'failed' && permitKey(r) === key)
}

/** Returns that the server took of a batch it refused: the stock has them, and not the batch. */
export const strayReturns = (
  id: string,
  movements: readonly { readonly type: string; readonly source: { readonly id: string | null } }[],
): number => movements.filter((m) => m.type === MOVEMENT_TYPES.RETURN && m.source.id === id).length
