import type { ItemRow } from '../../../data/deriveLedger'
import { dailyCodes } from '../../../domain/count'

/** What a count covers: the active items, and a stopped one while the book still has it. */
export function scopeRows(rows: readonly ItemRow[], scope: string): ItemRow[] {
  const chosen = dailyCodes(scope)
  return rows
    .filter((r) =>
      chosen
        ? chosen.includes(r.item.code)
        : (r.item.active || r.balance !== 0) && (scope === '' || r.item.category === scope),
    )
    .sort((a, b) => a.item.page - b.item.page || a.item.code.localeCompare(b.item.code))
}

/** `+3`, `-2`, `0`: a difference always says which way it goes. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : String(n))
