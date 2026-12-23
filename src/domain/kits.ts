/**
 * أطقم جاهزة: items that go out together, kept under a name, added to an issue batch at once. A kit
 * is no document and moves no stock: adding one is adding its items.
 */
import { z } from 'zod'
import type { IssueDraft } from './issue'
import { addRequested, removeRequested, setRequestedQty } from './issueEdit'
import type { StockView } from './issueStock'
import { normalizeDigits } from './search'
import type { Item } from './types'

export const MAX_KIT_NAME = 60
export const MAX_KIT_LINES = 50
export const MAX_KIT_QTY = 99_999

export const kitSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(MAX_KIT_NAME),
  lines: z
    .array(
      z.object({
        itemCode: z.string().min(1),
        qty: z.number().int().min(1).max(MAX_KIT_QTY),
      }),
    )
    .min(1)
    .max(MAX_KIT_LINES),
})
export type Kit = z.infer<typeof kitSchema>

/**
 * Two names that are the same name. Not the search's key: that drops dots, and here "4.5" and "45"
 * are two sizes.
 */
const sameName = (name: string): string =>
  normalizeDigits(name).trim().replace(/\s+/g, ' ').toLowerCase()

/** The kit that saving under this name would replace. */
export const kitNamed = (name: string, kits: readonly Kit[]): Kit | undefined =>
  kits.find((k) => sameName(k.name) === sameName(name))

/** What the batch asks for, as a kit under this name; the one of the same name is replaced. */
export function kitFrom(
  draft: Pick<IssueDraft, 'requested'>,
  name: string,
  kits: readonly Kit[],
  newId: () => string,
): Kit | null {
  const trimmed = name.trim().slice(0, MAX_KIT_NAME)
  if (trimmed === '' || draft.requested.length === 0) return null
  if (draft.requested.length > MAX_KIT_LINES) return null
  const same = kitNamed(trimmed, kits)
  return {
    id: same?.id ?? newId(),
    name: trimmed,
    lines: draft.requested.map((r) => ({
      itemCode: r.itemCode,
      qty: Math.min(r.qty, MAX_KIT_QTY),
    })),
  }
}

export const sortKits = (kits: readonly Kit[]): Kit[] =>
  [...kits].sort((a, b) => a.name.localeCompare(b.name, 'ar') || a.id.localeCompare(b.id))

export interface KitAdded {
  readonly draft: IssueDraft
  /** Items of the kit that are no longer in the store's list, by code. */
  readonly missing: readonly string[]
}

/** The batch with the kit's items on it, added to what it already asks for. */
export function addKit(
  draft: IssueDraft,
  kit: Kit,
  items: readonly Item[],
  stock: StockView,
): KitAdded {
  const byCode = new Map(items.map((i) => [i.code, i]))
  const missing: string[] = []
  let next = draft
  for (const line of kit.lines) {
    const item = byCode.get(line.itemCode)
    if (!item || !item.active) missing.push(line.itemCode)
    else next = addRequested(next, item, line.qty, stock)
  }
  return { draft: next, missing }
}

/** Takes a kit off again: each of its items back to what the batch asked for before. */
export function removeKit(
  draft: IssueDraft,
  before: IssueDraft,
  kit: Kit,
  stock: StockView,
): IssueDraft {
  return kit.lines.reduce((next, { itemCode }) => {
    const was = before.requested.find((r) => r.itemCode === itemCode)
    if (was) return setRequestedQty(next, itemCode, was.qty, stock)
    return removeRequested(next, itemCode)
  }, draft)
}
