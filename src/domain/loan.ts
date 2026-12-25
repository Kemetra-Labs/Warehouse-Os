/**
 * السلف: pieces lent to another hospital, or borrowed from one, until they are paid back.
 *
 * As a return to a company, a permit has no entry of its own kind: each line is a manual تسوية,
 * and the lines of one loan are tied by `source.id`. So the rules, the backup and an app that does
 * not know loans take them as they take any settlement. What is paid back is written under the
 * same loan, each time on a permit of its own. Cancelling a permit writes the reversal of its lines.
 */
import type { MovementRow } from './entry'
import { isRealDay, toMillis } from './dates'
import { buildReversal } from './ledger'
import { lineTotalMinor } from './money'
import { shortfalls as batchShortfalls } from './supplierReturn'
import { MOVEMENT_TYPES, type MovementSource, type NewMovement } from './types'

/** lent: we gave the pieces. borrowed: we took them. */
export type LoanSide = 'lent' | 'borrowed'

const PREFIX: Readonly<Record<LoanSide, string>> = { lent: 'ln-', borrowed: 'lb-' }
/** Which way the pieces of the first permit move the stock. */
const SIGN: Readonly<Record<LoanSide, 1 | -1>> = { lent: -1, borrowed: 1 }

/** The most lines of one permit: each is its own write. */
export const MAX_LOAN_LINES = 50

export const newLoanId = (side: LoanSide, uuid: string): string => `${PREFIX[side]}${uuid}`

export const loanSide = (id: string): LoanSide | null =>
  id.startsWith(PREFIX.lent) ? 'lent' : id.startsWith(PREFIX.borrowed) ? 'borrowed' : null

export const isLoan = (m: {
  readonly source: { readonly kind: MovementSource['kind']; readonly id?: string | null }
}): boolean => m.source.kind === 'manual' && loanSide(m.source.id ?? '') !== null

/** The movement is a payback, not a line of the loan itself. */
const isPayback = (m: MovementRow): boolean => m.id.startsWith(`${m.source.id}-B-`)

/** What a loan's movement is called, wherever it is listed: a note alone would not say. */
export function loanWord(m: {
  readonly qty: number
  readonly reverses: string | null
  readonly source: { readonly id?: string | null }
}): string {
  const side = loanSide(m.source.id ?? '') ?? 'lent'
  // Never by the reason, which is the person's own words. A payback moves the other way from its
  // loan; a cancel is told by the id of what it reverses.
  const payback = m.reverses === null ? m.qty * SIGN[side] < 0 : m.reverses.includes('-B-')
  if (side === 'lent') return payback ? 'رجوع سلفة' : 'سلفة'
  return payback ? 'رد استلاف' : 'استلاف'
}

export interface LoanPick {
  readonly itemCode: string
  readonly qty: number
  readonly batchNo: string | null
  readonly expiry: string | null
  /** The unit price: it is snapshotted on the movement. */
  readonly priceMinor: number
}

export interface LoanInput {
  readonly id: string
  readonly number: number
  readonly hospital: string
  readonly note: string
  /** `YYYY-MM-DD` */
  readonly businessDate: string
  readonly lines: readonly LoanPick[]
}

export interface PaybackInput {
  /** A UUID of this permit. */
  readonly id: string
  readonly number: number
  readonly businessDate: string
  readonly lines: readonly {
    readonly itemCode: string
    readonly qty: number
    /** The batch that came back, when it is the one that was lent. */
    readonly batchNo?: string | null
    readonly expiry?: string | null
  }[]
}

export interface LoanContext {
  readonly uid: string
  readonly deviceId: string
}

/** What a permit is checked against. */
export interface LoanCheck {
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  /** The journal. Lines of this same permit already in it do not count against it. */
  readonly movements: readonly MovementRow[]
}

export interface LoanLine {
  /** The movement's id. */
  readonly id: string
  readonly itemCode: string
  readonly qty: number
  readonly batchNo: string | null
  readonly expiry: string | null
  readonly priceMinor: number
  readonly cancelled: boolean
}

/** One printed permit: the loan itself, or one payment back. */
export interface LoanPermit {
  readonly number: number
  readonly day: string
  readonly lines: readonly LoanLine[]
  /** Every line was cancelled. */
  readonly cancelled: boolean
  readonly cancelReason: string | null
}

export interface Payback extends LoanPermit {
  readonly id: string
  /** When it was posted, in ms; the largest number until the server stamps it. */
  readonly postedMs: number
}

export interface Owed {
  readonly itemCode: string
  /** Lent or borrowed by the lines that stand. */
  readonly qty: number
  readonly back: number
  /** Still owed, one way or the other. */
  readonly left: number
  readonly priceMinor: number
}

export interface Loan extends LoanPermit {
  readonly id: string
  readonly side: LoanSide
  /** As its first line holds it: nothing until the server stamps it. */
  readonly postedAt: unknown
  readonly hospital: string
  readonly note: string
  readonly paybacks: readonly Payback[]
  readonly owed: readonly Owed[]
  readonly left: number
  readonly leftMinor: number
  /** More came back than went: two devices with no network. */
  readonly over: number
}

const lineNo = (id: string): number =>
  Number(id.slice(id.lastIndexOf('-') + 1).replace('L', '')) || 0

function permitOf(
  rows: readonly MovementRow[],
  reversal: ReadonlyMap<string, MovementRow>,
): LoanPermit {
  const lines = [...rows]
    .sort((a, b) => lineNo(a.id) - lineNo(b.id))
    .map((m): LoanLine => ({
      id: m.id,
      itemCode: m.itemCode,
      qty: Math.abs(m.qty),
      batchNo: m.batchNo,
      expiry: m.expiry,
      priceMinor: m.priceMinor,
      cancelled: reversal.has(m.id),
    }))
  return {
    number: Number(rows[0]?.docNumber) || 0,
    day: rows[0]?.businessDate ?? '',
    lines,
    cancelled: lines.every((l) => l.cancelled),
    cancelReason: lines.map((l) => reversal.get(l.id)?.reason).find((r) => r != null) ?? null,
  }
}

function owedOf(permit: LoanPermit, paybacks: readonly Payback[]): { owed: Owed[]; over: number } {
  const lent = new Map<string, { qty: number; priceMinor: number }>()
  for (const l of permit.lines) {
    if (l.cancelled) continue
    const known = lent.get(l.itemCode)
    lent.set(l.itemCode, { qty: (known?.qty ?? 0) + l.qty, priceMinor: l.priceMinor })
  }
  const back = new Map<string, number>()
  for (const l of paybacks.flatMap((p) => p.lines)) {
    if (!l.cancelled) back.set(l.itemCode, (back.get(l.itemCode) ?? 0) + l.qty)
  }
  let over = 0
  for (const [code, qty] of back) over += Math.max(0, qty - (lent.get(code)?.qty ?? 0))
  const owed = [...lent].map(([itemCode, { qty, priceMinor }]): Owed => {
    const returned = back.get(itemCode) ?? 0
    return { itemCode, qty, back: returned, left: Math.max(0, qty - returned), priceMinor }
  })
  return { owed, over }
}

const postedMs = (rows: readonly MovementRow[]): number =>
  toMillis(rows[0]?.postedAt) || Number.MAX_SAFE_INTEGER

const byNumber = <T extends { readonly number: number }>(a: T, b: T): number => a.number - b.number

/** The loans the journal holds, the latest first. */
export function loans(movements: readonly MovementRow[]): Loan[] {
  const reversal = new Map<string, MovementRow>()
  for (const m of movements) if (m.reverses !== null) reversal.set(m.reverses, m)
  const own = new Map<string, MovementRow[]>()
  for (const m of movements) {
    if (!isLoan(m) || m.reverses !== null || m.source.id === null) continue
    const rows = own.get(m.source.id)
    if (rows) rows.push(m)
    else own.set(m.source.id, [m])
  }
  return [...own]
    .sort(([, a], [, b]) => postedMs(b) - postedMs(a))
    .flatMap(([id, rows]): Loan[] => {
      const side = loanSide(id)
      const first = rows.filter((m) => !isPayback(m))
      // A payback that arrived before its loan: nothing to show until the loan does.
      if (side === null || first.length === 0) return []
      const groups = new Map<string, MovementRow[]>()
      for (const m of rows.filter(isPayback)) {
        const key = m.id.slice(0, m.id.lastIndexOf('-'))
        groups.set(key, [...(groups.get(key) ?? []), m])
      }
      const paybacks = [...groups]
        .map(([key, lines]): Payback => ({
          id: key.slice(`${id}-B-`.length),
          postedMs: postedMs(lines),
          ...permitOf(lines, reversal),
        }))
        .sort(byNumber)
      const permit = permitOf(first, reversal)
      const { owed, over } = owedOf(permit, paybacks)
      return [
        {
          ...permit,
          id,
          side,
          postedAt: first[0]?.postedAt,
          hospital: first[0]?.supplier?.trim() ?? '',
          note: first[0]?.reason ?? '',
          paybacks,
          owed,
          left: owed.reduce((n, o) => n + o.left, 0),
          leftMinor: owed.reduce((n, o) => n + lineTotalMinor(o.left, o.priceMinor), 0),
          over,
        },
      ]
    })
}

/**
 * What is still to be seen to. One cancelled on a device while the other recorded what came back
 * is among them.
 */
export const openLoans = (all: readonly Loan[]): Loan[] =>
  all.filter((l) => l.over > 0 || (!l.cancelled && l.left > 0))

/** One series for every loan and payback permit. */
export const nextLoanNumber = (all: readonly Loan[]): number =>
  all.reduce((n, l) => Math.max(n, l.number, ...l.paybacks.map((p) => p.number)), 0) + 1

const totals = (
  lines: readonly { readonly itemCode: string; readonly qty: number }[],
): Map<string, number> => {
  const out = new Map<string, number>()
  for (const l of lines) out.set(l.itemCode, (out.get(l.itemCode) ?? 0) + l.qty)
  return out
}

function common(day: string, lines: readonly { readonly qty: number }[], today: string): string[] {
  const out: string[] = []
  if (lines.length === 0) out.push('ضيف صنف واحد على الأقل.')
  if (lines.length > MAX_LOAN_LINES) out.push(`الإذن الواحد آخره ${MAX_LOAN_LINES} سطر.`)
  if (lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0)) {
    out.push('اكتب كمية كل صنف، أكبر من صفر.')
  }
  if (!isRealDay(day)) out.push('التاريخ مش صحيح.')
  else if (day > today) out.push('التاريخ ما ينفعش يكون في المستقبل.')
  return out
}

/** Everything that blocks saving a new loan, in Arabic. Empty means it can go. */
export function loanProblems(input: LoanInput, check: LoanCheck): string[] {
  const out: string[] = []
  const side = loanSide(input.id)
  if (input.hospital.trim() === '') out.push('اكتب اسم المستشفى.')
  out.push(...common(input.businessDate, input.lines, check.today))
  if (side === 'lent') {
    // Sent again after half of it was written: those lines are part of what is asked, not gone.
    const others = check.movements.filter((m) => m.source.id !== input.id)
    out.push(...batchShortfalls({ id: input.id, lines: input.lines }, others))
  }
  return out
}

/** Everything that blocks saving a payback. */
export function paybackProblems(loan: Loan, input: PaybackInput, check: LoanCheck): string[] {
  const out = common(input.businessDate, input.lines, check.today)
  if (input.businessDate < loan.day) out.push('الرد ما ينفعش يكون قبل السلفة.')
  const own = `${loan.id}-B-${input.id}-`
  // The lines of this very permit already written are not paid twice.
  const written = totals(loan.paybacks.filter((p) => p.id === input.id).flatMap((p) => p.lines))
  for (const [code, qty] of totals(input.lines)) {
    const left = (loan.owed.find((o) => o.itemCode === code)?.left ?? 0) + (written.get(code) ?? 0)
    if (qty > left) out.push(`الصنف ${code}: الباقي ${left} بس، ومكتوب ${qty}.`)
  }
  if (loan.side === 'borrowed') {
    out.push(
      // No movement has an empty source id: the lines already written are left out by their own ids.
      ...batchShortfalls(
        {
          id: '',
          lines: input.lines.map((l) => ({
            ...l,
            batchNo: l.batchNo ?? null,
            expiry: l.expiry ?? null,
          })),
        },
        check.movements.filter((m) => !m.id.startsWith(own)),
      ),
    )
  }
  return out
}

export interface PlannedLoanLine {
  readonly id: string
  readonly movement: NewMovement
}

interface Written {
  readonly loanId: string
  readonly hospital: string
  readonly note: string
  readonly number: number
  readonly businessDate: string
  readonly qtySign: 1 | -1
}

const movementOf = (w: Written, l: LoanPick, ctx: LoanContext): NewMovement => ({
  type: MOVEMENT_TYPES.ADJUST,
  itemCode: l.itemCode,
  qty: w.qtySign * l.qty,
  businessDate: w.businessDate,
  priceMinor: l.priceMinor,
  batchNo: l.batchNo,
  expiry: l.expiry,
  docNumber: String(w.number),
  reference: null,
  note: null,
  supplier: w.hospital,
  source: { kind: 'manual', id: w.loanId },
  substituteFor: null,
  reverses: null,
  reason: w.note,
  deviceId: ctx.deviceId,
  createdBy: ctx.uid,
})

/** One movement per line, with ids fixed by the permit and the line. `loanProblems` comes first. */
export function planLoan(input: LoanInput, ctx: LoanContext): PlannedLoanLine[] {
  const side = loanSide(input.id)
  if (side === null) throw new Error(`not a loan id: ${input.id}`)
  const written: Written = {
    loanId: input.id,
    hospital: input.hospital.trim(),
    note: input.note.trim() || (side === 'lent' ? 'سلفة' : 'استلاف'),
    number: input.number,
    businessDate: input.businessDate,
    qtySign: SIGN[side],
  }
  return input.lines.map((l, i) => ({
    id: `${input.id}-L${i + 1}`,
    movement: movementOf(written, l, ctx),
  }))
}

/** The lines of a payback, at the loan's own price. `paybackProblems` comes first. */
export function planPayback(
  loan: Pick<Loan, 'id' | 'side' | 'hospital' | 'owed'>,
  input: PaybackInput,
  ctx: LoanContext,
): PlannedLoanLine[] {
  const written: Written = {
    loanId: loan.id,
    hospital: loan.hospital,
    note: loan.side === 'lent' ? 'رجوع سلفة' : 'رد استلاف',
    number: input.number,
    businessDate: input.businessDate,
    qtySign: SIGN[loan.side] === 1 ? -1 : 1,
  }
  return input.lines.map((l, i) => ({
    id: `${loan.id}-B-${input.id}-${i + 1}`,
    movement: movementOf(
      written,
      {
        itemCode: l.itemCode,
        qty: l.qty,
        batchNo: l.batchNo ?? null,
        expiry: l.expiry ?? null,
        priceMinor: loan.owed.find((o) => o.itemCode === l.itemCode)?.priceMinor ?? 0,
      },
      ctx,
    ),
  }))
}

export interface LoanCancel extends LoanContext {
  readonly reason: string
  readonly today: string
  readonly movements: readonly MovementRow[]
}

/**
 * What blocks cancelling a permit. A loan with something paid back stands until that is cancelled
 * first, and pieces the permit added to the stock must still be there.
 */
export function loanCancelProblems(
  loan: Loan,
  permit: LoanPermit,
  input: Pick<LoanCancel, 'reason' | 'movements'>,
): string[] {
  const out: string[] = []
  const isLoanItself = permit.lines.some((l) => l.id.startsWith(`${loan.id}-L`))
  if (input.reason.trim() === '') out.push('اكتب السبب.')
  if (isLoanItself && loan.paybacks.some((p) => !p.cancelled)) {
    out.push('في رد متسجّل على الإذن ده. الغيه الأول.')
  }
  const adds = (loan.side === 'borrowed') === isLoanItself
  const standing = permit.lines.filter((l) => !l.cancelled)
  if (adds) out.push(...batchShortfalls({ id: '', lines: standing }, input.movements))
  return out
}

/** The reversal of every line of a permit that still stands. */
export function planLoanCancel(permit: LoanPermit, input: LoanCancel): PlannedLoanLine[] {
  const byId = new Map(input.movements.map((m) => [m.id, m]))
  return permit.lines.flatMap((l): PlannedLoanLine[] => {
    const original = byId.get(l.id)
    if (l.cancelled || !original || original.source.id === null) return []
    const { id, data } = buildReversal(original, {
      reason: input.reason,
      businessDate: input.today,
      deviceId: input.deviceId,
      createdBy: input.uid,
      source: { kind: 'manual', id: original.source.id },
    })
    // The permit's number and hospital stay on the reversal, so that it says what it undoes.
    const { docNumber, supplier } = original
    return [{ id, movement: { ...data, docNumber, supplier } }]
  })
}

export interface BatchOut {
  readonly itemCode: string
  readonly batchNo: string
  readonly expiry: string | null
  /** At least this many of the batch are still with another hospital. */
  readonly qty: number
}

/**
 * The batches lent out and surely not back. A payback may name no batch, so what came back of a loan
 * is taken to be of the batch in hand: the shelf is never said to hold fewer than it may.
 */
export function lentBatches(movements: readonly MovementRow[]): BatchOut[] {
  return loans(movements).flatMap((loan) => {
    if (loan.side !== 'lent') return []
    const named = new Map<string, BatchOut>()
    for (const l of loan.lines) {
      if (l.cancelled || l.batchNo === null) continue
      const key = [l.itemCode, l.batchNo, l.expiry ?? ''].join('\u0000')
      const qty = (named.get(key)?.qty ?? 0) + l.qty
      named.set(key, { itemCode: l.itemCode, batchNo: l.batchNo, expiry: l.expiry, qty })
    }
    return [...named.values()].flatMap((b) => {
      const back = loan.owed.find((o) => o.itemCode === b.itemCode)?.back ?? 0
      return b.qty > back ? [{ ...b, qty: b.qty - back }] : []
    })
  })
}
