/**
 * كشف حساب المندوب: what a representative took in the posted batches of a period, and what came back
 * of it. A return counts against the batch it came from, whenever it came, so the statement of a
 * past month says what is still with them of it today.
 */
import type { IssueRow, MovementRow } from './entry'
import { normalizeArabic, normalizeDigits } from './search'
import { MOVEMENT_TYPES } from './types'

export const NO_REP = 'من غير مندوب'

/** Pieces and their value at the price of the day they were issued. */
export interface Taken {
  readonly issued: number
  readonly returned: number
  readonly issuedMinor: number
  readonly returnedMinor: number
}

export interface RepBatch extends Taken {
  /** Pieces recorded as brought back beyond what went out: not counted, and to be settled by hand. */
  readonly extra: number
  readonly id: string
  readonly number: number
  readonly day: string
  readonly permits: readonly string[]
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
}

/** Names are typed by hand: letter forms, dots and spaces must not split one person in two. */
export const repKey = (name: string): string =>
  normalizeArabic(normalizeDigits(name.trim() === '' ? NO_REP : name))
    .replace(/\p{Cf}/gu, '')
    .replace(/ٱ/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[ئی]/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[\s.]+/g, ' ')
    .trim()
    .replace(/(^| )عبد /g, '$1عبد')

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

function takenBy(m: MovementRow): Taken | null {
  const value = m.qty * m.priceMinor
  if (m.type === MOVEMENT_TYPES.ISSUE && m.source.kind === 'issue')
    return { ...NOTHING, issued: m.qty, issuedMinor: value }
  if (m.type === MOVEMENT_TYPES.RETURN && m.source.kind === 'manual')
    return { ...NOTHING, returned: m.qty, returnedMinor: value }
  return null
}

/**
 * Two devices with no network can record one return twice. Beyond what went out it is no longer
 * this item coming back, and must not hide other pieces that are still out.
 */
function capped(t: Taken): { readonly taken: Taken; readonly extra: number } {
  const extra = Math.max(0, t.returned - t.issued)
  if (extra === 0) return { taken: t, extra }
  const returnedMinor = Math.round((t.returnedMinor * t.issued) / t.returned)
  return { taken: { ...t, returned: t.issued, returnedMinor }, extra }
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
  const perBatch = new Map(posted.map((b) => [b.id, new Map<string, Taken>()]))
  const cameBack = new Map<string, Taken>()
  for (const m of movements) {
    if (m.source.id === null || m.reverses !== null || reversed.has(m.id)) continue
    const items = perBatch.get(m.source.id)
    const taken = takenBy(m)
    if (!items || !taken) continue
    items.set(m.itemCode, plus(items.get(m.itemCode) ?? NOTHING, taken))
    if (taken.returned > 0 && m.businessDate >= from && m.businessDate <= to)
      cameBack.set(m.source.id, plus(cameBack.get(m.source.id) ?? NOTHING, taken))
  }

  const groups = new Map<string, IssueRow[]>()
  for (const b of posted) {
    const key = repKey(b.rep)
    const known = groups.get(key)
    if (known) known.push(b)
    else groups.set(key, [b])
  }
  return [...groups]
    .flatMap(([key, all]): RepStatement[] => {
      const own = all.filter((b) => b.businessDate >= from && b.businessDate <= to)
      const older = totalOf(
        all.flatMap((b) => (b.businessDate < from ? [cameBack.get(b.id) ?? NOTHING] : [])),
      )
      if (own.length === 0 && older.returned === 0) return []
      const written = (b: IssueRow): string => b.rep.trim() || NO_REP
      const [name = NO_REP] = byUse(all.map(written))
      const items = new Map<string, Taken>()
      const rows = own.map((b): RepBatch => {
        let sum = NOTHING
        let extra = 0
        for (const [code, recorded] of perBatch.get(b.id) ?? []) {
          const line = capped(recorded)
          items.set(code, plus(items.get(code) ?? NOTHING, line.taken))
          sum = plus(sum, line.taken)
          extra += line.extra
        }
        return {
          id: b.id,
          number: b.number,
          day: b.businessDate,
          permits: b.permits,
          extra,
          ...sum,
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
          earlier: { pieces: older.returned, minor: older.returnedMinor },
          ...totalOf(rows),
        },
      ]
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
}
