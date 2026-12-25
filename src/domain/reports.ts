/**
 * The office reports, purely: the month's movement statement, the reorder list, and the batches
 * near their expiry. Each is derived from the ledger, like every other number on screen.
 */
import { cairoToday, expiryEndDay, toMillis } from './dates'
import { pricesInUse, type MovementRow } from './entry'
import { effect } from './ledger'
import { MOVEMENT_TYPES, STATUS_LABELS, type Item } from './types'
import { lentBatches } from './loan'
import { returnedToCompany } from './supplierReturn'

// ---------------------------------------------------------------- the month's statement

/** How the workbook marks the balance an item started with. */
export const OPENING_NOTE = 'رصيد افتتاحي'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const isMonth = (text: string): boolean => MONTH.test(text)

/** The month before a `YYYY-MM` (or before the month of a day). */
export function previousMonth(day: string): string {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`
}

const lastDayOf = (month: string): string => expiryEndDay(month) ?? `${month}-31`

export interface MonthlyRow {
  readonly item: Item
  readonly opening: number
  readonly received: number
  readonly issued: number
  readonly returned: number
  /** Settlements typed by hand, signed. */
  readonly adjusted: number
  /** Cancels, in this month, of documents dated in an earlier month, signed. */
  readonly cancelledEarlier: number
  readonly closing: number
  /** The price in use at the end of the month. */
  readonly priceMinor: number
  readonly valueMinor: number
}

export type MonthlyTotals = Omit<MonthlyRow, 'item' | 'priceMinor'>

export interface MonthlyReport {
  readonly month: string
  /** The last day counted: the month's end, or today for the month still running. */
  readonly until: string
  readonly rows: readonly MonthlyRow[]
  readonly totals: MonthlyTotals
  /** Movements up to `until` that were posted after the month had ended. */
  readonly postedLate: number
}

export interface MonthlyInput {
  /** The stored items, with their own price and when it was set by hand. */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly month: string
  readonly today: string
}

type Column = 'opening' | 'received' | 'issued' | 'returned' | 'adjusted' | 'cancelledEarlier'
type Sums = Record<Column, number>
const noSums = (): Sums => ({
  opening: 0,
  received: 0,
  issued: 0,
  returned: 0,
  adjusted: 0,
  cancelledEarlier: 0,
})

const COLUMN_OF: Readonly<Record<MovementRow['type'], Column>> = {
  [MOVEMENT_TYPES.ADD]: 'received',
  [MOVEMENT_TYPES.ISSUE]: 'issued',
  [MOVEMENT_TYPES.RETURN]: 'returned',
  [MOVEMENT_TYPES.ADJUST]: 'adjusted',
}

/** A balance the workbook started with, not something that happened on its day. */
export const isOpening = (m: MovementRow): boolean =>
  m.source.kind === 'import' && (m.note ?? '').trim() === OPENING_NOTE

/**
 * Where a movement of the month is written. A cancel takes back the column of what it cancels
 * when both are in the month, so a document cancelled at once leaves no trace in the figures;
 * the cancel of an older document has a column of its own, because that month is already printed.
 */
function columnOf(m: MovementRow, byId: ReadonlyMap<string, MovementRow>, month: string): Column {
  if (m.businessDate < `${month}-01` || isOpening(m)) return 'opening'
  if (m.reverses === null) return COLUMN_OF[m.type]
  const original = byId.get(m.reverses)
  return original?.businessDate.startsWith(month) ? COLUMN_OF[original.type] : 'cancelledEarlier'
}

/** What each item cost on `until`: today's price is wrong for a month that is already over. */
function pricesAt(
  items: readonly Item[],
  movements: readonly MovementRow[],
  until: string,
): ReadonlyMap<string, number> {
  const last = new Map<string, MovementRow>()
  for (const m of movements) {
    // A cancel, or a return from a batch, repeats an older price.
    if (m.reverses !== null || (m.source.kind === 'manual' && m.source.id !== null)) continue
    const known = last.get(m.itemCode)
    if (
      !known ||
      m.businessDate > known.businessDate ||
      (m.businessDate === known.businessDate && toMillis(m.postedAt) >= toMillis(known.postedAt))
    )
      last.set(m.itemCode, m)
  }
  const asOf = items.map((item): Item => {
    const setMs = toMillis(item.priceSetAt)
    if (setMs === 0 || cairoToday(new Date(setMs)) <= until) return item
    // Set by hand later: what it was before is known only from the movements.
    const before = last.get(item.code)?.priceMinor ?? item.priceMinor
    return { ...item, priceSetAt: null, priceMinor: before }
  })
  return pricesInUse(asOf, movements)
}

export function monthlyReport(input: MonthlyInput): MonthlyReport {
  const { items, month, today } = input
  const end = lastDayOf(month)
  const until = today < end ? today : end
  const byId = new Map(input.movements.map((m) => [m.id, m]))
  const movements = input.movements.filter((m) => m.businessDate <= until)
  const sums = new Map<string, Sums>()
  const closing = new Map<string, number>()
  let postedLate = 0
  for (const m of movements) {
    const own = sums.get(m.itemCode) ?? noSums()
    const column = columnOf(m, byId, month)
    // Issued is written as a positive number, so its effect turns round.
    own[column] += column === 'issued' ? -effect(m) : effect(m)
    sums.set(m.itemCode, own)
    closing.set(m.itemCode, (closing.get(m.itemCode) ?? 0) + effect(m))
    const posted = toMillis(m.postedAt)
    if (m.source.kind !== 'import' && posted > 0 && cairoToday(new Date(posted)) > end)
      postedLate += 1
  }
  const prices = pricesAt(items, movements, until)
  const rows = items
    .map((item): MonthlyRow => {
      const own = sums.get(item.code) ?? noSums()
      const balance = closing.get(item.code) ?? 0
      const priceMinor = prices.get(item.code) ?? item.priceMinor
      return { item, ...own, closing: balance, priceMinor, valueMinor: balance * priceMinor }
    })
    // A stopped item is listed only while it still has something to account for.
    .filter((r) => r.item.active || r.closing !== 0 || moved(r))
    .sort((a, b) => a.item.page - b.item.page || a.item.code.localeCompare(b.item.code))
  return { month, until, rows, totals: totalsOf(rows), postedLate }
}

/** Something happened to the item in the month. */
export const moved = (r: MonthlyTotals): boolean =>
  r.received !== 0 ||
  r.issued !== 0 ||
  r.returned !== 0 ||
  r.adjusted !== 0 ||
  r.cancelledEarlier !== 0

function totalsOf(rows: readonly MonthlyRow[]): MonthlyTotals {
  const sum = (of: (r: MonthlyRow) => number): number => rows.reduce((n, r) => n + of(r), 0)
  return {
    opening: sum((r) => r.opening),
    received: sum((r) => r.received),
    issued: sum((r) => r.issued),
    returned: sum((r) => r.returned),
    adjusted: sum((r) => r.adjusted),
    cancelledEarlier: sum((r) => r.cancelledEarlier),
    closing: sum((r) => r.closing),
    valueMinor: sum((r) => r.valueMinor),
  }
}

// ---------------------------------------------------------------- the reorder list

/** Movements that a later cancel took back. */
export const reversedIds = (movements: readonly MovementRow[]): ReadonlySet<string> =>
  new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))

/**
 * What was asked for, per item: the pieces issued of it, plus the pieces of a substitute that went
 * out in its place. A piece issued as a substitute counts for the item that was missing. What came
 * back was not used, so it is not asked for again.
 */
export function demandOf(movements: readonly MovementRow[]): ReadonlyMap<string, number> {
  const reversed = reversedIds(movements)
  const out = new Map<string, number>()
  for (const m of movements) {
    if (reversed.has(m.id)) continue
    const sign = m.type === MOVEMENT_TYPES.ISSUE ? 1 : m.type === MOVEMENT_TYPES.RETURN ? -1 : 0
    if (sign === 0) continue
    const code = m.substituteFor?.itemCode ?? m.itemCode
    out.set(code, (out.get(code) ?? 0) + sign * m.qty)
  }
  return new Map([...out].map(([code, qty]) => [code, Math.max(0, qty)]))
}

export interface StockRow {
  readonly item: Item
  readonly balance: number
  readonly reorder: number
  readonly status: string
}

export interface ReorderRow extends StockRow {
  /** Pieces asked for in a month, one decimal. */
  readonly monthly: number
  /** The same, not rounded: what an item asked for once a year is told by. */
  readonly perMonth: number
  /** Ordered and not here yet. */
  readonly onTheWay: number
  readonly suggested: number
  readonly valueMinor: number
}

/**
 * Active items at or under their reorder point, the emptiest first. The suggestion covers `cover`
 * months of what was asked for, never less than the reorder point, minus what is in the store and
 * what is on the way. An item that what is on the way covers is left out.
 */
export function reorderList(
  rows: readonly StockRow[],
  movements: readonly MovementRow[],
  /** Months of consumption the ledger holds. */
  months: number,
  cover: number,
  onTheWay: ReadonlyMap<string, number> = new Map(),
): ReorderRow[] {
  const demand = demandOf(movements)
  return rows
    .filter((r) => r.item.active && r.status !== STATUS_LABELS.AVAILABLE)
    .map((r): ReorderRow => {
      const perMonth = (demand.get(r.item.code) ?? 0) / Math.max(1, months)
      const coming = onTheWay.get(r.item.code) ?? 0
      const target = Math.max(r.reorder, Math.ceil(perMonth * cover - 1e-9))
      const suggested = Math.max(0, target - r.balance - coming)
      return {
        ...r,
        monthly: Math.round(perMonth * 10) / 10,
        perMonth,
        onTheWay: coming,
        suggested,
        valueMinor: suggested * r.item.priceMinor,
      }
    })
    .filter((r) => r.onTheWay === 0 || r.suggested > 0)
    .sort((a, b) => Math.sign(a.balance) - Math.sign(b.balance) || a.item.page - b.item.page)
}

// ---------------------------------------------------------------- batches as received

export interface ReceivedBatch {
  readonly itemCode: string
  readonly batchNo: string | null
  readonly expiry: string | null
  /** Pieces received of it. What is left of a batch is not known: issues carry no batch. */
  readonly received: number
  readonly lastReceived: string
}

/** The batches written at receiving, without cancelled receipts. */
export function receivedBatches(movements: readonly MovementRow[]): ReceivedBatch[] {
  const reversed = reversedIds(movements)
  const out = new Map<string, ReceivedBatch>()
  for (const m of movements) {
    if (m.type !== MOVEMENT_TYPES.ADD || reversed.has(m.id)) continue
    if (m.batchNo === null && m.expiry === null) continue
    const key = [m.itemCode, m.batchNo ?? '', m.expiry ?? ''].join('\u0000')
    const known = out.get(key)
    out.set(key, {
      itemCode: m.itemCode,
      batchNo: m.batchNo,
      expiry: m.expiry,
      received: (known?.received ?? 0) + m.qty,
      lastReceived:
        known && known.lastReceived > m.businessDate ? known.lastReceived : m.businessDate,
    })
  }
  return [...out.values()].sort(
    (a, b) =>
      (a.expiry ?? '9999').localeCompare(b.expiry ?? '9999') ||
      (a.batchNo ?? '').localeCompare(b.batchNo ?? ''),
  )
}

export type ExpiryLevel = 'expired' | 'soon' | 'later'

/** Days ahead that count as near, and as worth knowing. */
export const EXPIRY_SOON_DAYS = 90
export const EXPIRY_LATER_DAYS = 180

export interface ExpiryAlert extends ReceivedBatch {
  readonly item: Item
  readonly level: ExpiryLevel
  readonly balance: number
  /** The most still in the store: never more than was received and kept, or than is left. */
  readonly atMost: number
}

const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/**
 * Batches past their expiry, or within 180 days of it, of items still in the store. A reminder to
 * look at the shelf: nothing is blocked, and an item with no balance has nothing to look for.
 */
export function expiryAlerts(
  rows: readonly Pick<StockRow, 'item' | 'balance'>[],
  movements: readonly MovementRow[],
  today: string,
): ExpiryAlert[] {
  const byCode = new Map(rows.map((r) => [r.item.code, r]))
  const soon = addDays(today, EXPIRY_SOON_DAYS)
  const later = addDays(today, EXPIRY_LATER_DAYS)
  const batchId = (m: Pick<MovementRow, 'itemCode' | 'batchNo' | 'expiry'>): string =>
    [m.itemCode, m.batchNo ?? '', m.expiry ?? ''].join('\u0000')
  // Pieces of a batch sent back to the company, or lent out, are not on the shelf any more.
  const sentBack = new Map<string, number>()
  for (const m of returnedToCompany(movements)) {
    sentBack.set(batchId(m), (sentBack.get(batchId(m)) ?? 0) - m.qty)
  }
  for (const b of lentBatches(movements)) {
    sentBack.set(batchId(b), (sentBack.get(batchId(b)) ?? 0) + b.qty)
  }
  const alerts = receivedBatches(movements).flatMap((batch): ExpiryAlert[] => {
    const row = byCode.get(batch.itemCode)
    const end = batch.expiry === null ? null : expiryEndDay(batch.expiry)
    if (!row || row.balance <= 0 || end === null || end > later) return []
    const level = end < today ? 'expired' : end <= soon ? 'soon' : 'later'
    const atMost = Math.min(batch.received - (sentBack.get(batchId(batch)) ?? 0), row.balance)
    if (atMost <= 0) return []
    return [{ ...batch, item: row.item, level, balance: row.balance, atMost }]
  })
  // By the last day each covers: `2026-12` ends after `2026-12-10`, though its text sorts before.
  const endOf = (a: ExpiryAlert): string => expiryEndDay(a.expiry ?? '') ?? ''
  return alerts.sort((a, b) => endOf(a).localeCompare(endOf(b)))
}
