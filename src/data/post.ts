/**
 * The one way anything is posted (research R12, simplified): a journal entry created once under
 * a deterministic id. Pure: the Firebase write and the server check are injected, so this is
 * tested with fake-indexeddb and fakes.
 *
 * The entry is put in the outbox first, so it survives the app closing; then it is sent. A
 * create that lands is acked. A create the server refuses is either already there (an earlier
 * send of the same entry landed: cleared) or truly refused (failed, kept for the unsent screen).
 */
import type { GtinLink } from '../domain/receipt'
import type { NewEntry } from '../domain/types'
import type { Outbox, OutboxEntry } from './outbox'

/** The outbox `kind` of every entry. */
export const ENTRY_KIND = 'entry'

/** What the outbox stores: enough to show it and to send it again. */
export interface EntryPayload {
  readonly id: string
  readonly entry: NewEntry
  /** Words for the unsent screen, e.g. "استلام إذن 19808953". */
  readonly label: string
  /** Barcodes a receipt teaches its items; written beside the entry, idempotently. */
  readonly gtinLinks: readonly GtinLink[]
}

/**
 * Resolves true when the server holds the entry with the same content, false when it does not
 * hold it. Throws `EntryConflictError` when it holds it with other content (another device
 * posted the same draft differently), and a transient error when the server cannot be reached.
 */
export type EntryCheck = (payload: EntryPayload) => Promise<boolean>

/** What posting needs of the outbox. */
export type PostOutbox = Pick<
  Outbox,
  'put' | 'putAll' | 'markAcked' | 'markFailed' | 'markUnanswered'
>

export interface PostDeps {
  readonly outbox: PostOutbox
  /** Sends the entry. Resolves when the server acknowledges it. */
  readonly commit: (payload: EntryPayload) => Promise<void>
  readonly check: EntryCheck
}

/**
 * `acked`: the server confirmed. `cleared`: it already held it. `failed`: refused, and kept in the
 * outbox. `pending`: the server could not be reached to know; ask again later.
 */
export type PostOutcome = 'acked' | 'cleared' | 'failed' | 'pending'

/** Shown to the user, and kept in the outbox row's error: it is how the unsent screen knows. */
export const CONFLICT_MESSAGE = 'المستند ده اتعتمد من جهاز تاني بمحتوى مختلف'

export class EntryConflictError extends Error {
  constructor() {
    super(CONFLICT_MESSAGE)
    this.name = 'EntryConflictError'
  }
}

const TRANSIENT_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'network-request-failed',
  'resource-exhausted',
])

/** An error that says "could not reach the server", not "the server said no". */
export function isTransientError(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : null
  return typeof code === 'string' && TRANSIENT_CODES.has(code.replace(/^firestore\//, ''))
}

/** The error codes a stored reason holds (see `messageOf`). */
export function codesIn(error: string | null): readonly string[] {
  return [...(error ?? '').matchAll(/(?:^|[\s/])([a-z]+(?:-[a-z]+)*):/g)].map((m) => m[1] ?? '')
}

/** A stored reason that says the server was never heard: the document may have landed. */
export const wasUnanswered = (error: string | null): boolean =>
  codesIn(error).some((code) => TRANSIENT_CODES.has(code))

export function messageOf(err: unknown): string {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : null
  const text = err instanceof Error ? err.message : String(err)
  return typeof code === 'string' ? `${code}: ${text}` : text
}

async function decide(
  payload: EntryPayload,
  deps: PostDeps,
  error: string,
  attempt?: string,
): Promise<PostOutcome> {
  try {
    if (await deps.check(payload)) {
      await deps.outbox.markAcked(payload.id, attempt)
      return 'cleared'
    }
    await deps.outbox.markFailed(payload.id, error, attempt)
  } catch (err) {
    const reason = `${error}: ${messageOf(err)}`
    // The network went before the answer: not a refusal, so it is asked again, not given up.
    if (isTransientError(err)) {
      await deps.outbox.markUnanswered(payload.id, reason, attempt)
      return 'pending'
    }
    await deps.outbox.markFailed(payload.id, reason, attempt)
  }
  return 'failed'
}

/** Sends a queued entry; never rejects. Settles when the server answers (never while offline). */
export async function send(
  payload: EntryPayload,
  deps: PostDeps,
  attempt?: string,
): Promise<PostOutcome> {
  try {
    await deps.commit(payload)
  } catch (err) {
    return decide(payload, deps, messageOf(err), attempt)
  }
  try {
    await deps.outbox.markAcked(payload.id, attempt)
  } catch {
    // The server has it. A stale entry is cleared by the check on the next app start.
  }
  return 'acked'
}

/** A queued entry. `committed` settles when the server answers (never while offline). */
export interface Queued {
  readonly committed: Promise<PostOutcome>
}

/**
 * Queues the entry in the outbox, then sends it without waiting for the server: the returned
 * promise resolves as soon as the outbox holds it, so the screen never blocks offline. (The
 * server's answer is wrapped in an object: an async function would otherwise wait for it.)
 */
export async function queueEntry(payload: EntryPayload, deps: PostDeps): Promise<Queued> {
  const attempt = await deps.outbox.put({ id: payload.id, kind: ENTRY_KIND, payload })
  return { committed: send(payload, deps, attempt) }
}

/**
 * Several entries that make one document: all are held before the first is sent, so the app
 * closing or a failed write never leaves a part of it.
 */
export async function queueEntries(
  payloads: readonly EntryPayload[],
  deps: PostDeps,
): Promise<Queued> {
  const attempts = await deps.outbox.putAll(
    payloads.map((payload) => ({ id: payload.id, kind: ENTRY_KIND, payload })),
  )
  const sent = payloads.map((payload, i) => send(payload, deps, attempts[i]))
  return {
    committed: Promise.all(sent).then((all) => all.find((o) => o !== 'acked') ?? 'acked'),
  }
}

export type ReattachResult = Exclude<PostOutcome, 'acked'>

/** Reads a stored payload back; null when it is not an entry payload. */
export function payloadOf(row: Pick<OutboxEntry, 'kind' | 'payload'>): EntryPayload | null {
  if (row.kind !== ENTRY_KIND) return null
  const p = row.payload as Partial<EntryPayload> | null
  if (typeof p !== 'object' || p === null) return null
  if (typeof p.id !== 'string' || typeof p.entry !== 'object' || p.entry === null) return null
  return { id: p.id, entry: p.entry, label: p.label ?? '', gtinLinks: p.gtinLinks ?? [] }
}

/**
 * App start, and again when the network is back: for each pending entry, ask the server. Held:
 * clear it. Not held: send it again (the create is idempotent: it lands once or is refused as
 * existing). Unreachable: leave it pending and report it.
 */
export async function reattachPending(
  deps: PostDeps & { readonly outbox: Pick<Outbox, 'list'> },
): Promise<ReattachResult[]> {
  const rows = (await deps.outbox.list()).filter((r) => r.status === 'pending')
  const results: ReattachResult[] = []
  for (const row of rows) {
    const payload = payloadOf(row)
    if (!payload) {
      await deps.outbox.markFailed(row.id, 'unreadable')
      results.push('failed')
      continue
    }
    try {
      if (await deps.check(payload)) {
        await deps.outbox.markAcked(payload.id, row.attempt)
        results.push('cleared')
        continue
      }
    } catch (err) {
      if (isTransientError(err)) {
        results.push('pending')
        continue
      }
      await deps.outbox.markFailed(payload.id, messageOf(err), row.attempt)
      results.push('failed')
      continue
    }
    // The check can have waited long: by now a person may have closed it, or posted it corrected.
    const now = (await deps.outbox.list()).find((r) => r.id === row.id)
    if (now?.status !== 'pending' || now.attempt !== row.attempt) continue
    const outcome = await send(payload, deps, row.attempt)
    results.push(outcome === 'acked' ? 'cleared' : outcome)
  }
  return results
}

/** Sends a failed entry again from the unsent screen, once: a second tap finds it on its way. */
export async function retryEntry(
  row: OutboxEntry,
  deps: PostDeps & { readonly outbox: Pick<Outbox, 'reopen'> },
): Promise<{ readonly ok: false } | { readonly ok: true; readonly outcome: Promise<PostOutcome> }> {
  const payload = payloadOf(row)
  if (!payload) return { ok: false }
  const attempt = await deps.outbox.reopen(row)
  if (attempt === null) return { ok: true, outcome: Promise.resolve('pending') }
  return { ok: true, outcome: send(payload, deps, attempt) }
}
