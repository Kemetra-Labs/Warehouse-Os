/**
 * كشف حساب المندوب: what a representative took in the posted batches of a period, and what came back
 * of it. A return counts against the batch it came from, whenever it came, so the statement of a
 * past month says what is still with them of it today.
 */
import type { IssueRow, MovementRow } from './entry'
import { extraReturns, returnableLines, returnsOfBatch } from './returns'
import { normalizeArabic, normalizeDigits } from './search'

export const NO_REP = 'من غير مندوب'

/** Pieces and their value at the price of the day they were issued. */
export interface Taken {
  readonly issued: number
  readonly returned: number
  readonly issuedMinor: number
  readonly returnedMinor: number
}

export interface RepBatch extends Taken {
  readonly id: string
  readonly number: number
  readonly day: string
  readonly permits: readonly string[]
}

/** A batch with more recorded as brought back than went out: to be settled by hand. */
export interface Unsettled {
  readonly id: string
  readonly number: number
  /** The pieces beyond. They are in none of the figures. */
  readonly extra: number
}

export interface RepItem extends Taken {
  readonly itemCode: string
}

export interface RepStatement extends Taken {
  /** As it is compared: see `repKey`. */
  readonly key: string
  /** As it was written most often. */
  readonly name: string
  /** The other ways it was written in the period. */
  readonly spellings: readonly string[]
  /** The oldest first, as on an account. */
  readonly batches: readonly RepBatch[]
  /** What was taken, the most still with them first. */
  readonly items: readonly RepItem[]
  /** Brought back in the period, of batches from before it: not in the figures above. */
  readonly earlier: { readonly pieces: number; readonly minor: number }
  readonly unsettled: readonly Unsettled[]
}

/** Names are typed by hand: letter forms, dots and spaces must not split one person in two. */
export const repKey = (name: string): string =>
  normalizeArabic(normalizeDigits(name.trim() === '' ? NO_REP : name))
    .replace(/\p{Cf}/gu, '')
    .replace(/ٱ/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[ئی]/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[\s.]+/g, '')

export const netOf = (t: Taken): number => t.issued - t.returned
export const netMinorOf = (t: Taken): number => t.issuedMinor - t.returnedMinor

const NOTHING: Taken = { issued: 0, returned: 0, issuedMinor: 0, returnedMinor: 0 }

const plus = (a: Taken, b: Taken): Taken => ({
  issued: a.issued + b.issued,
  returned: a.returned + b.returned,
  issuedMinor: a.issuedMinor + b.issuedMinor,
  returnedMinor: a.returnedMinor + b.returnedMinor,
})

export const totalOf = (rows: readonly Taken[]): Taken => rows.reduce(plus, NOTHING)

/**
 * What one batch comes to, per item. Two devices with no network can record one return twice: what
 * is beyond a line is left out, so it cannot hide pieces of another line that are still out.
 */
function takenOf(movements: readonly MovementRow[], batchId: string): Map<string, Taken> {
  const out = new Map<string, Taken>()
  for (const line of returnableLines(movements, batchId)) {
    const { itemCode, priceMinor } = line.movement
    const returned = Math.min(line.returned, line.issued)
    const taken: Taken = {
      issued: line.issued,
      returned,
      issuedMinor: line.issued * priceMinor,
      returnedMinor: returned * priceMinor,
    }
    out.set(itemCode, plus(out.get(itemCode) ?? NOTHING, taken))
  }
  return out
}

/** The names of a representative, the most written first. */
function byUse(names: readonly string[]): string[] {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar')).map(([n]) => n)
}

export interface RepInput {
  readonly issueBatches: readonly IssueRow[]
  readonly movements: readonly MovementRow[]
  /** `YYYY-MM-DD`, both included: the days of the batches. */
  readonly from: string
  readonly to: string
}

/** One statement per representative with a posted batch or a return in the period, by name. */
export function repStatements(input: RepInput): RepStatement[] {
  const { issueBatches, movements, from, to } = input
  const posted = issueBatches.filter((b) => b.status === 'posted')
  const reversed = new Set(movements.flatMap((m) => (m.reverses === null ? [] : [m.reverses])))
  const perBatch = new Map(posted.map((b): [string, MovementRow[]] => [b.id, []]))
  for (const m of movements) {
    if (m.source.id === null || m.reverses !== null || reversed.has(m.id)) continue
    perBatch.get(m.source.id)?.push(m)
  }
  const movementsOf = (b: IssueRow): readonly MovementRow[] => perBatch.get(b.id) ?? []
  const within = (day: string): boolean => day >= from && day <= to

  const groups = new Map<string, IssueRow[]>()
  for (const b of posted) {
    const key = repKey(b.rep)
    const known = groups.get(key)
    if (known) known.push(b)
    else groups.set(key, [b])
  }
  return [...groups]
    .flatMap(([key, all]): RepStatement[] => {
      const own = all.filter((b) => within(b.businessDate))
      const older = all
        .filter((b) => b.businessDate < from)
        .map((batch) => ({
          batch,
          back: returnsOfBatch(movementsOf(batch), batch.id).filter((m) => within(m.businessDate)),
        }))
        .filter((o) => o.back.length > 0)
      if (own.length === 0 && older.length === 0) return []
      const back = older.flatMap((o) => o.back)
      const written = (b: IssueRow): string => b.rep.trim() || NO_REP
      const [name = NO_REP] = byUse(all.map(written))
      const items = new Map<string, Taken>()
      const rows = own.map((b): RepBatch => {
        const taken = takenOf(movementsOf(b), b.id)
        for (const [code, t] of taken) items.set(code, plus(items.get(code) ?? NOTHING, t))
        return {
          id: b.id,
          number: b.number,
          day: b.businessDate,
          permits: b.permits,
          ...totalOf([...taken.values()]),
        }
      })
      return [
        {
          key,
          name,
          spellings: byUse(own.map(written)).filter((n) => n !== name),
          batches: rows.sort((a, b) => a.day.localeCompare(b.day) || a.number - b.number),
          items: [...items]
            .map(([itemCode, t]) => ({ itemCode, ...t }))
            .sort((a, b) => netOf(b) - netOf(a) || a.itemCode.localeCompare(b.itemCode)),
          earlier: {
            pieces: back.reduce((n, m) => n + m.qty, 0),
            minor: back.reduce((n, m) => n + m.qty * m.priceMinor, 0),
          },
          unsettled: [...older.map((o) => o.batch), ...own].flatMap((b): Unsettled[] => {
            const extra = extraReturns(movementsOf(b), b.id).reduce((n, e) => n + e.qty, 0)
            return extra === 0 ? [] : [{ id: b.id, number: b.number, extra }]
          }),
          ...totalOf(rows),
        },
      ]
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
}
