/**
 * مرتجع للشركة: goods sent back to the company that brought them, on one printed permit.
 *
 * A permit has no entry of its own kind. Each of its lines is a manual تسوية that takes the pieces
 * off the stock, and the lines are tied by `source.id`. So the rules, the backup and an app that
 * does not know permits take them as they take any settlement. Cancelling one writes the reversal
 * of every line, as cancelling a document does.
 */
import type { MovementRow } from './entry'
import { isRealDay, toMillis } from './dates'
import { batchBalances, buildReversal, itemBalances } from './ledger'
import { lineTotalMinor } from './money'
import { MOVEMENT_TYPES, type MovementSource, type NewMovement } from './types'

const PREFIX = 'sr-'

export const newReturnId = (uuid: string): string => `${PREFIX}${uuid}`

export const isSupplierReturn = (m: {
  readonly source: { readonly kind: MovementSource['kind']; readonly id?: string | null }
}): boolean => m.source.kind === 'manual' && (m.source.id?.startsWith(PREFIX) ?? false)

export interface ReturnPick {
  readonly itemCode: string
  readonly qty: number
  readonly batchNo: string | null
  readonly expiry: string | null
  /** The unit price now: it is snapshotted on the movement. */
  readonly priceMinor: number
}

export interface ReturnInput {
  readonly id: string
  readonly number: number
  readonly supplier: string
  readonly reason: string
  /** `YYYY-MM-DD` */
  readonly businessDate: string
  readonly lines: readonly ReturnPick[]
}

export interface ReturnContext {
  readonly uid: string
  readonly deviceId: string
}

/** What a permit is checked against. */
export interface ReturnCheck {
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  /** The journal. Lines of this same permit already in it do not count against it. */
  readonly movements: readonly MovementRow[]
}

/** The most lines of one permit: each is its own write. */
export const MAX_RETURN_LINES = 50

/** More than the store holds of an item, or than ever came of a batch. */
export function shortfalls(
  input: {
    readonly id: string
    readonly lines: readonly Omit<ReturnPick, 'priceMinor'>[]
  },
  movements: readonly MovementRow[],
): string[] {
  // Sent again after half of it was written: those lines are part of what is asked, not gone.
  const others = movements.filter((m) => m.source.id !== input.id)
  const balances = itemBalances(others)
  const items = new Map<string, number>()
  const batches = new Map<string, Omit<ReturnPick, 'priceMinor'>>()
  for (const l of input.lines) {
    items.set(l.itemCode, (items.get(l.itemCode) ?? 0) + l.qty)
    if (l.batchNo === null) continue
    const key = [l.itemCode, l.batchNo, l.expiry ?? ''].join('\u0000')
    batches.set(key, { ...l, qty: (batches.get(key)?.qty ?? 0) + l.qty })
  }
  const out: string[] = []
  for (const [code, qty] of items) {
    const held = Math.max(0, balances.get(code) ?? 0)
    if (qty > held) out.push(`الصنف ${code}: الرصيد ${held} بس، ومكتوب ${qty}.`)
  }
  // Issues name no batch, so a batch's balance can only be too high: more than it is wrong for sure.
  for (const l of batches.values()) {
    const batch = batchBalances(others, l.itemCode).find(
      (b) => b.batchNo === l.batchNo && b.expiry === l.expiry,
    )
    const held = Math.max(0, batch?.balance ?? 0)
    if (l.qty > held) {
      out.push(`الصنف ${l.itemCode}: التشغيلة ${l.batchNo} ما فيهاش غير ${held}، ومكتوب ${l.qty}.`)
    }
  }
  return out
}

/** Everything that blocks saving a permit, in Arabic. Empty means it can go. */
export function returnProblems(input: ReturnInput, check: ReturnCheck): string[] {
  const out: string[] = []
  if (input.supplier.trim() === '') out.push('اختار الشركة.')
  if (input.lines.length === 0) out.push('ضيف صنف واحد على الأقل.')
  if (input.lines.length > MAX_RETURN_LINES) {
    out.push(`الإذن الواحد آخره ${MAX_RETURN_LINES} سطر.`)
  }
  if (input.lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0)) {
    out.push('اكتب كمية كل صنف، أكبر من صفر.')
  }
  out.push(...shortfalls(input, check.movements))
  if (input.reason.trim() === '') out.push('اكتب السبب.')
  if (!isRealDay(input.businessDate)) out.push('التاريخ مش صحيح.')
  else if (input.businessDate > check.today) out.push('التاريخ ما ينفعش يكون في المستقبل.')
  return out
}

export interface PlannedReturn {
  readonly id: string
  readonly movement: NewMovement
}

/**
 * One movement per line, with ids fixed by the permit and the line: the same permit sent again
 * writes nothing twice. `returnProblems` comes first.
 */
export function planSupplierReturn(input: ReturnInput, ctx: ReturnContext): PlannedReturn[] {
  return input.lines.map((l, i) => ({
    id: `${input.id}-L${i + 1}`,
    movement: {
      type: MOVEMENT_TYPES.ADJUST,
      itemCode: l.itemCode,
      qty: -l.qty,
      businessDate: input.businessDate,
      priceMinor: l.priceMinor,
      batchNo: l.batchNo,
      expiry: l.expiry,
      docNumber: String(input.number),
      reference: null,
      note: null,
      supplier: input.supplier.trim(),
      source: { kind: 'manual' as const, id: input.id },
      substituteFor: null,
      reverses: null,
      reason: input.reason.trim(),
      deviceId: ctx.deviceId,
      createdBy: ctx.uid,
    },
  }))
}

export interface ReturnedLine {
  /** The movement's id. */
  readonly id: string
  readonly itemCode: string
  readonly qty: number
  readonly batchNo: string | null
  readonly expiry: string | null
  readonly priceMinor: number
  readonly cancelled: boolean
}

export interface SupplierReturn {
  readonly id: string
  readonly number: number
  readonly day: string
  /** As its first line holds it: nothing until the server stamps it. */
  readonly postedAt: unknown
  readonly supplier: string
  readonly reason: string
  readonly lines: readonly ReturnedLine[]
  /** Every line was cancelled. */
  readonly cancelled: boolean
  readonly cancelReason: string | null
  /** Of the lines that stand. */
  readonly pieces: number
  readonly valueMinor: number
}

const lineNo = (id: string): number => Number(id.slice(id.lastIndexOf('L') + 1)) || 0

/** The permits the journal holds, the latest first. */
export function supplierReturns(movements: readonly MovementRow[]): SupplierReturn[] {
  const reversal = new Map<string, MovementRow>()
  for (const m of movements) if (m.reverses !== null) reversal.set(m.reverses, m)
  const permits = new Map<string, MovementRow[]>()
  for (const m of movements) {
    if (!isSupplierReturn(m) || m.reverses !== null || m.source.id === null) continue
    const own = permits.get(m.source.id)
    if (own) own.push(m)
    else permits.set(m.source.id, [m])
  }
  const posted = (rows: readonly MovementRow[]): number =>
    toMillis(rows[0]?.postedAt) || Number.MAX_SAFE_INTEGER
  return [...permits]
    .sort(([, a], [, b]) => posted(b) - posted(a))
    .map(([id, rows]): SupplierReturn => {
      const lines = [...rows]
        .sort((a, b) => lineNo(a.id) - lineNo(b.id))
        .map((m): ReturnedLine => ({
          id: m.id,
          itemCode: m.itemCode,
          qty: -m.qty,
          batchNo: m.batchNo,
          expiry: m.expiry,
          priceMinor: m.priceMinor,
          cancelled: reversal.has(m.id),
        }))
      const standing = lines.filter((l) => !l.cancelled)
      const first = rows[0]
      return {
        id,
        number: Number(first?.docNumber) || 0,
        day: first?.businessDate ?? '',
        postedAt: first?.postedAt,
        supplier: first?.supplier?.trim() ?? '',
        reason: first?.reason ?? '',
        lines,
        cancelled: standing.length === 0,
        cancelReason: lines.map((l) => reversal.get(l.id)?.reason).find((r) => r != null) ?? null,
        pieces: standing.reduce((n, l) => n + l.qty, 0),
        valueMinor: standing.reduce((n, l) => n + lineTotalMinor(l.qty, l.priceMinor), 0),
      }
    })
}

export const nextReturnNumber = (permits: readonly Pick<SupplierReturn, 'number'>[]): number =>
  permits.reduce((n, p) => Math.max(n, p.number), 0) + 1

/** The reversal of every line that still stands. */
export function planReturnCancel(
  permit: Pick<SupplierReturn, 'id' | 'lines'>,
  movements: readonly MovementRow[],
  ctx: {
    readonly reason: string
    readonly today: string
    readonly uid: string
    readonly deviceId: string
  },
): PlannedReturn[] {
  const byId = new Map(movements.map((m) => [m.id, m]))
  return permit.lines.flatMap((l): PlannedReturn[] => {
    const original = byId.get(l.id)
    if (l.cancelled || !original) return []
    const { id, data } = buildReversal(original, {
      reason: ctx.reason,
      businessDate: ctx.today,
      deviceId: ctx.deviceId,
      createdBy: ctx.uid,
      source: { kind: 'manual', id: permit.id },
    })
    // The permit's number and company stay on the reversal, so that it says what it undoes.
    const { docNumber, supplier } = original
    return [{ id, movement: { ...data, docNumber, supplier } }]
  })
}

/** The lines of permits that still stand: what left the store for a company. */
export function returnedToCompany(movements: readonly MovementRow[]): MovementRow[] {
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  return movements.filter((m) => isSupplierReturn(m) && m.reverses === null && !reversed.has(m.id))
}
