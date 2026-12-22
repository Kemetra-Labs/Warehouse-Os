import type { ItemRow } from '../../../data/deriveLedger'

/** What a count covers: the active items, and a stopped one while the book still has it. */
export function scopeRows(rows: readonly ItemRow[], scope: string): ItemRow[] {
  return rows
    .filter(
      (r) => (r.item.active || r.balance !== 0) && (scope === '' || r.item.category === scope),
    )
    .sort((a, b) => a.item.page - b.item.page || a.item.code.localeCompare(b.item.code))
}

/** `+3`, `-2`, `0`: a difference always says which way it goes. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : String(n))
