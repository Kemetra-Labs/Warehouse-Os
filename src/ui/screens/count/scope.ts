import type { ItemRow } from '../../../data/deriveLedger'
import { dailyCodes } from '../../../domain/count'
import { compareByLocation } from '../../../domain/items'

/** What a count covers: the active items, and a stopped one while the book still has it, shelf by shelf. */
export function scopeRows(rows: readonly ItemRow[], scope: string): ItemRow[] {
  const chosen = dailyCodes(scope)
  return rows
    .filter((r) =>
      chosen
        ? chosen.includes(r.item.code)
        : (r.item.active || r.balance !== 0) && (scope === '' || r.item.category === scope),
    )
    .sort((a, b) => compareByLocation(a.item, b.item))
}

/** `+3`, `-2`, `0`: a difference always says which way it goes. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : String(n))
