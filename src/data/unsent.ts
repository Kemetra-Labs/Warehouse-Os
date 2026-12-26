/**
 * The unsent-documents view of the outbox: a readable summary of each entry still waiting for
 * the network or refused by the server. Pure.
 */
import type { EntryKind } from '../domain/types'
import { ltrNumbers } from '../domain/itemLabel'
import { isOpenEntry, type OutboxEntry } from './outbox'
import { CONFLICT_MESSAGE, payloadOf } from './post'

export type UnsentKind = 'receipt' | 'issue' | 'cancel' | 'adjust' | 'count' | 'unknown'

/** One movement the entry would write. */
export interface UnsentLine {
  readonly itemCode: string
  readonly name: string
  readonly type: string
  readonly qty: number
  readonly priceMinor: number
  readonly batchNo: string | null
  readonly expiry: string | null
}

export interface UnsentView {
  readonly id: string
  readonly kind: UnsentKind
  readonly title: string
  readonly subtitle: string
  readonly businessDate: string
  readonly status: OutboxEntry['status']
  readonly error: string | null
  /** The server holds this document with other content: sending it again can never work. */
  readonly conflict: boolean
  readonly createdAt: number
  readonly lines: readonly UnsentLine[]
}

/** Names are looked up by the caller (the entry only holds item codes). */
export type NameOf = (itemCode: string) => string

const KINDS: Readonly<Record<EntryKind, UnsentKind>> = {
  receipt: 'receipt',
  issue: 'issue',
  cancel: 'cancel',
  manual: 'adjust',
  import: 'unknown',
  count: 'count',
}

function subtitleOf(entry: NonNullable<ReturnType<typeof payloadOf>>['entry']): string {
  if (entry.receipt) return entry.receipt.supplier.trim() || 'من غير شركة'
  if (entry.issue) return entry.issue.rep.trim() || 'من غير مندوب'
  if (entry.count) return `${entry.count.lines.length} صنف · ${entry.movements.length} فرق`
  const reason = entry.reason ?? entry.movements[0]?.reason ?? ''
  return reason ? `السبب: ${reason}` : ''
}

/** A readable summary of an outbox entry; a broken payload still shows up. */
export function describeUnsent(row: OutboxEntry, nameOf: NameOf = (c) => c): UnsentView {
  const common = {
    id: row.id,
    status: row.status,
    error: row.error,
    conflict: row.error?.includes(CONFLICT_MESSAGE) ?? false,
    createdAt: row.createdAt,
  }
  const payload = payloadOf(row)
  if (!payload) {
    return {
      ...common,
      kind: 'unknown',
      title: 'مستند مش معروف',
      subtitle: row.kind,
      businessDate: '',
      lines: [],
    }
  }
  const { entry } = payload
  return {
    ...common,
    kind: KINDS[entry.kind] ?? 'unknown',
    title: ltrNumbers(payload.label) || 'مستند',
    subtitle: subtitleOf(entry),
    businessDate: entry.businessDate,
    lines: entry.movements.map((m) => ({
      itemCode: m.itemCode,
      name: nameOf(m.itemCode),
      type: m.type,
      qty: m.qty,
      priceMinor: m.priceMinor,
      batchNo: m.batchNo,
      expiry: m.expiry,
    })),
  }
}

/** Failed entries first (they need a person), then the ones still waiting, then the closed. */
const RANK: Readonly<Record<UnsentView['status'], number>> = {
  failed: 0,
  pending: 1,
  reviewed: 2,
  dropped: 2,
}

export function sortUnsent(views: readonly UnsentView[]): UnsentView[] {
  return [...views].sort((a, b) => RANK[a.status] - RANK[b.status] || a.createdAt - b.createdAt)
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Documents the server has not taken for a day or more, and the age of the oldest in days. */
export function stuckDocuments(
  entries: readonly Pick<OutboxEntry, 'status' | 'createdAt'>[],
  now: number,
): { readonly count: number; readonly days: number } {
  const old = entries.filter((e) => isOpenEntry(e) && now - e.createdAt >= DAY_MS)
  const oldest = Math.min(now, ...old.map((e) => e.createdAt))
  return { count: old.length, days: Math.floor((now - oldest) / DAY_MS) }
}
