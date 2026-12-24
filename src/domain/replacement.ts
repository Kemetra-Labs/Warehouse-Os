/**
 * طلب استبدال: the batches near their expiry, by the company that brought them, to ask it for
 * fresher ones. Asking moves nothing: the pieces leave the stock on a return permit, once the
 * company takes them.
 */
import type { MovementRow } from './entry'
import { parseQtyInput } from './fieldInput'
import { itemLabel } from './itemLabel'
import { namesByUse } from './recentNames'
import { reversedIds, type ExpiryAlert } from './reports'
import { returnedToCompany } from './supplierReturn'
import { NO_SUPPLIER, supplierKey } from './supplierStatement'
import { MOVEMENT_TYPES } from './types'

/** `received` and `atMost` are of what this company brought. */
export interface ReplacementLine extends ExpiryAlert {
  /** The batch and the company: one line of the request. */
  readonly key: string
  /** The company's delivery notes it came on, as far as they are known. */
  readonly deliveries: readonly string[]
  /** What to offer first: the lines of an item never ask for more than is left of it. */
  readonly suggested: number
}

export interface ReplacementGroup {
  /** As a company is compared: see `supplierKey`. */
  readonly key: string
  /** As it was written most often. */
  readonly name: string
  /** The nearest expiry first. */
  readonly lines: readonly ReplacementLine[]
}

interface Brought {
  readonly names: string[]
  readonly deliveries: Set<string>
  received: number
  /** On a return permit to this same company. */
  sentBack: number
  lastReceived: string
}

const batchId = (b: Pick<MovementRow, 'itemCode' | 'batchNo' | 'expiry'>): string =>
  [b.itemCode, b.batchNo ?? '', b.expiry ?? ''].join('\u0000')

/** What each company brought of each of these batches. */
function broughtBy(
  alerts: readonly ExpiryAlert[],
  movements: readonly MovementRow[],
): ReadonlyMap<string, ReadonlyMap<string, Brought>> {
  const items = new Map(alerts.map((a) => [a.itemCode, a.item]))
  const out = new Map(alerts.map((a) => [batchId(a), new Map<string, Brought>()]))
  const reversed = reversedIds(movements)
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ADD || reversed.has(m.id)) continue
    const companies = out.get(batchId(m))
    if (!companies) continue
    // The workbook did not always say who brought it: then the item's own company. A receipt posted
    // here without a company is not guessed at.
    const written = (m.supplier ?? '').trim()
    const guess = m.source.kind === 'receipt' ? '' : (items.get(m.itemCode)?.supplier ?? '').trim()
    const name = written || guess
    const key = supplierKey(name)
    const own = companies.get(key) ?? {
      names: [],
      deliveries: new Set<string>(),
      received: 0,
      sentBack: 0,
      lastReceived: '',
    }
    own.names.push(name || NO_SUPPLIER)
    own.received += m.qty
    if (m.businessDate > own.lastReceived) own.lastReceived = m.businessDate
    const delivery = m.source.kind === 'receipt' ? (m.docNumber ?? '').trim() : ''
    if (delivery !== '') own.deliveries.add(delivery)
    companies.set(key, own)
  }
  for (const m of returnedToCompany(movements)) {
    const own = out.get(batchId(m))?.get(supplierKey(m.supplier ?? ''))
    if (own) own.sentBack -= m.qty
  }
  return out
}

interface Draft {
  readonly names: string[]
  readonly lines: ReplacementLine[]
  /** Of each item, what the lines before did not ask for. */
  readonly left: Map<string, number>
}

/** One group per company, by name; the batches of no known company come last. */
export function replacementGroups(
  alerts: readonly ExpiryAlert[],
  movements: readonly MovementRow[],
): ReplacementGroup[] {
  const brought = broughtBy(alerts, movements)
  const groups = new Map<string, Draft>()
  for (const a of alerts) {
    for (const [company, own] of brought.get(batchId(a)) ?? []) {
      const atMost = Math.min(a.atMost, own.received - own.sentBack)
      if (atMost <= 0) continue
      const group: Draft = groups.get(company) ?? { names: [], lines: [], left: new Map() }
      groups.set(company, group)
      const left = group.left.get(a.itemCode) ?? a.balance
      const suggested = Math.min(atMost, left)
      group.left.set(a.itemCode, left - suggested)
      group.names.push(...own.names)
      group.lines.push({
        ...a,
        key: `${company}\u0000${batchId(a)}`,
        received: own.received,
        lastReceived: own.lastReceived,
        deliveries: [...own.deliveries],
        atMost,
        suggested,
      })
    }
  }
  const unnamed = supplierKey(NO_SUPPLIER)
  return [...groups]
    .map(([key, g]) => ({ key, name: namesByUse(g.names)[0] ?? NO_SUPPLIER, lines: g.lines }))
    .sort(
      (a, b) =>
        Number(a.key === unnamed) - Number(b.key === unnamed) || a.name.localeCompare(b.name, 'ar'),
    )
}

/** A line that is asked for, with the quantity as it was typed. */
export interface AskedLine {
  readonly line: ReplacementLine
  readonly text: string
}

/** A quantity that can be asked for of this line; null for anything else. */
export function askedQty({ line, text }: AskedLine): number | null {
  const qty = parseQtyInput(text)
  return qty === null || qty === 0 || qty > line.atMost ? null : qty
}

/** The first thing that keeps the request from going out, in Arabic. Null when it can go. */
export function requestProblem(asked: readonly AskedLine[]): string | null {
  if (asked.length === 0) return 'علّم على صنف واحد على الأقل.'
  const sums = new Map<string, number>()
  for (const a of asked) {
    const name = itemLabel(a.line.item)
    const qty = askedQty(a)
    if (qty === null) return `اكتب كمية ${name} من 1 لحد ${a.line.atMost}.`
    const sum = (sums.get(a.line.itemCode) ?? 0) + qty
    if (sum > a.line.balance) {
      return `مكتوب من ${name} ${sum} في كل التشغيلات، والرصيد ${a.line.balance} بس.`
    }
    sums.set(a.line.itemCode, sum)
  }
  return null
}
