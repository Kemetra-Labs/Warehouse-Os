import { itemBalances } from '../domain/ledger'
import { project, type StoredEntry } from '../domain/entry'
import type { Item } from '../domain/types'
import type { BackupEntry, BackupItem } from '../excel/readBackup'

export interface StockChange {
  readonly code: string
  readonly name: string
  readonly before: number
  readonly after: number
}

export interface PriceChange {
  readonly code: string
  readonly name: string
  readonly beforeMinor: number
  readonly afterMinor: number
}

export interface NewItem {
  readonly code: string
  readonly name: string
  /** Its balance once the documents of the backup are there. */
  readonly balance: number
}

export interface RestoreChanges {
  readonly newItems: readonly NewItem[]
  /** Of the items the program already has. */
  readonly stock: readonly StockChange[]
  /** As above: the price in use follows the latest purchase, which a restore can bring. */
  readonly prices: readonly PriceChange[]
}

export interface Held {
  readonly items: readonly Item[]
  readonly entries: readonly StoredEntry[]
}

const asItem = ({ priceSetAtMs, ...item }: BackupItem): Item => ({
  ...item,
  priceSetAt: priceSetAtMs === null ? null : new Date(priceSetAtMs),
  updatedAt: new Date(0),
})

const asEntry = ({ postedAtMs, originalPostedAtMs, ...entry }: BackupEntry): StoredEntry => ({
  ...entry,
  postedAt: new Date(originalPostedAtMs ?? postedAtMs),
  originalPostedAt: null,
})

/** What the screens will show differently once `items` and `entries` are written over `held`. */
export function restoreChanges(
  held: Held,
  added: { readonly items: readonly BackupItem[]; readonly entries: readonly BackupEntry[] },
): RestoreChanges {
  const codes = new Set(held.items.map((i) => i.code))
  const ids = new Set(held.entries.map((e) => e.id))
  const items = added.items.filter((i) => !codes.has(i.code)).map(asItem)
  const entries = added.entries.filter((e) => !ids.has(e.id)).map(asEntry)
  const before = project({ ...held, drafts: [] })
  const after = project({
    items: [...held.items, ...items],
    entries: [...held.entries, ...entries],
    drafts: [],
  })
  const had = itemBalances(before.movements)
  const has = itemBalances(after.movements)
  const priceAfter = new Map(after.items.map((i) => [i.code, i.priceMinor]))
  return {
    newItems: items.map((i) => ({
      code: i.code,
      name: i.nameAr,
      balance: has.get(i.code) ?? 0,
    })),
    stock: before.items.flatMap((i) => {
      const [from, to] = [had.get(i.code) ?? 0, has.get(i.code) ?? 0]
      return from === to ? [] : [{ code: i.code, name: i.nameAr, before: from, after: to }]
    }),
    prices: before.items.flatMap((i) => {
      const to = priceAfter.get(i.code) ?? i.priceMinor
      if (to === i.priceMinor) return []
      return [{ code: i.code, name: i.nameAr, beforeMinor: i.priceMinor, afterMinor: to }]
    }),
  }
}
