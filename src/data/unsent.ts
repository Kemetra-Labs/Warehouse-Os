/**
 * The unsent-documents view of the outbox: a readable summary of each entry still waiting for
 * the network or refused by the server. Pure.
 */
import type { EntryKind } from '../domain/types'
import type { OutboxEntry } from './outbox'
import { payloadOf } from './post'

export type UnsentKind = 'receipt' | 'issue' | 'cancel' | 'adjust' | 'unknown'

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
}

function subtitleOf(entry: NonNullable<ReturnType<typeof payloadOf>>['entry']): string {
  if (entry.receipt) return entry.receipt.supplier.trim() || 'من غير شركة'
  if (entry.issue) return entry.issue.rep.trim() || 'من غير مندوب'
  const reason = entry.reason ?? entry.movements[0]?.reason ?? ''
  return reason ? `السبب: ${reason}` : ''
}

/** A readable summary of an outbox entry; a broken payload still shows up. */
export function describeUnsent(row: OutboxEntry, nameOf: NameOf = (c) => c): UnsentView {
  const common = {
    id: row.id,
    status: row.status,
    error: row.error,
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
    title: payload.label || 'مستند',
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

/** Failed entries first (they need a person), then the ones still waiting for the network. */
export function sortUnsent(views: readonly UnsentView[]): UnsentView[] {
  const rank = (v: UnsentView): number => (v.status === 'failed' ? 0 : 1)
  return [...views].sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt)
}
