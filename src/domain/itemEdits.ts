/**
 * An item edit, from the moment it is typed until the server holds it. It keeps the value each
 * field had when it was changed, so that a field another device changed meanwhile is seen, and
 * asked about, instead of being written over.
 */
import type { StoredItem } from './items'
import type { Item } from './types'

export type EditField = Exclude<keyof StoredItem, 'code' | 'gtins' | 'priceSetAt'>

/** What a person calls each field. A new item field must be named here: it can clash too. */
export const FIELD_LABELS: Readonly<Record<EditField, string>> = {
  page: 'رقم الصفحة',
  category: 'الفئة',
  nameAr: 'الاسم بالعربي',
  nameEn: 'الاسم بالإنجليزي',
  material: 'الخامة',
  size: 'المقاس',
  unit: 'الوحدة',
  supplier: 'الشركة الموردة',
  authorityCode: 'كود الهيئة',
  priceMinor: 'السعر',
  reorderManual: 'حد الطلب اليدوي',
  location: 'المكان',
  active: 'حالة الصنف',
}
const FIELDS = Object.keys(FIELD_LABELS) as EditField[]

export type FieldValue = string | number | boolean | null

export interface FieldEdit {
  /**
   * What the server may hold without another device having changed it: the value this device saw,
   * and each one it has tried to send.
   */
  readonly from: readonly FieldValue[]
  readonly to: FieldValue
  /** The server holds a value this device never saw. Not sent until a person picks one. */
  readonly clash: boolean
}

/** When a price was typed, and the receipt whose price was in use then, which it goes over. */
export interface PriceSet {
  readonly at: number
  readonly over: string | null
}

/** Changes to an item that exists. */
export interface HeldChange {
  readonly kind: 'change'
  readonly at: number
  /** Null while no price is among the fields. */
  readonly priced: PriceSet | null
  readonly fields: Readonly<Partial<Record<EditField, FieldEdit>>>
  /** Barcodes are a set: both devices' additions and removals go in, so they never clash. */
  readonly addGtins: readonly string[]
  readonly removeGtins: readonly string[]
}

/** An item made on this device. */
export interface HeldNew {
  readonly kind: 'new'
  readonly at: number
  readonly item: StoredItem
  /** Null until its price is edited: the first one is not set over any purchase. */
  readonly priced: PriceSet | null
  /** What was sent of it. The server may hold one of these though no answer came. */
  readonly tried: readonly StoredItem[]
  /** Another device gave the code to another item first. Not sent until a person decides. */
  readonly taken: boolean
}

export type HeldEdit = HeldChange | HeldNew
/**
 * By item code. A new item whose code was taken is under `takenKey` instead: the code belongs to
 * the other item from then on, and that one can be edited too.
 */
export type HeldEdits = Readonly<Record<string, HeldEdit>>

export const takenKey = (code: string): string => `taken:${code}`

/** An item just made on this device. */
export const newItem = (item: StoredItem, at: number): HeldNew => ({
  kind: 'new',
  at,
  item,
  priced: null,
  tried: [],
  taken: false,
})

const union = <T>(...lists: readonly (readonly T[])[]): T[] => [...new Set(lists.flat())]
const without = <T>(list: readonly T[], gone: readonly T[]): T[] =>
  list.filter((v) => !gone.includes(v))
const entriesOf = (h: HeldChange): [EditField, FieldEdit][] =>
  Object.entries(h.fields) as [EditField, FieldEdit][]
/** An item that never had a place and one taken off its place are the same: neither has one. */
export const valueOf = (item: Partial<StoredItem>, field: EditField): FieldValue =>
  item[field] ?? (field === 'location' ? '' : null)

function orNothing(h: HeldChange): HeldChange | null {
  const some = entriesOf(h).length + h.addGtins.length + h.removeGtins.length > 0
  if (!some) return null
  return h.priced && !h.fields.priceMinor ? { ...h, priced: null } : h
}

/**
 * `patch` typed over `base`, the stored item as this device showed it. `over` is the receipt whose
 * price was in use then.
 */
export function changeOf(
  base: StoredItem,
  patch: Partial<StoredItem>,
  at: number,
  over: string | null = null,
): HeldChange {
  const fields = Object.fromEntries(
    FIELDS.filter((f) => patch[f] !== undefined).map((f): [EditField, FieldEdit] => [
      f,
      { from: [valueOf(base, f)], to: valueOf(patch, f), clash: false },
    ]),
  )
  const gtins = patch.gtins ?? base.gtins
  return {
    kind: 'change',
    at,
    priced: patch.priceMinor === undefined ? null : { at, over },
    fields,
    addGtins: without(gtins, base.gtins),
    removeGtins: without(base.gtins, gtins),
  }
}

function changed(item: StoredItem, h: HeldChange): StoredItem {
  const typed = entriesOf(h).filter(([, e]) => !e.clash)
  return {
    ...item,
    ...(Object.fromEntries(typed.map(([f, e]) => [f, e.to])) as Partial<StoredItem>),
    gtins: union(without(item.gtins, h.removeGtins), h.addGtins),
  }
}

/** A later edit on top of what is still held. */
export function mergeHeld(prev: HeldEdit | null, next: HeldChange): HeldEdit | null {
  if (prev === null) return orNothing(next)
  const priced = next.priced ?? prev.priced
  if (prev.kind === 'new') return { ...prev, priced, item: changed(prev.item, next) }
  const fields = { ...prev.fields }
  for (const [f, e] of entriesOf(next)) {
    const old = fields[f]
    if (!old) {
      fields[f] = e
      continue
    }
    // What was typed here and never sent is not a value the server can hold because of us.
    const seen = old.clash ? e.from : without(e.from, [old.to])
    const from = union(old.from, seen)
    // Back to where it was: nothing to send. A price set again is still a price that was set.
    if (f !== 'priceMinor' && from.every((v) => v === e.to)) delete fields[f]
    else fields[f] = { ...e, from }
  }
  return orNothing({
    kind: 'change',
    at: next.at,
    priced,
    fields,
    addGtins: without(union(prev.addGtins, next.addGtins), next.removeGtins),
    removeGtins: without(union(prev.removeGtins, next.removeGtins), next.addGtins),
  })
}

/** Whether some of it can be sent now, without asking anyone. */
export function isUnsent(h: HeldEdit): boolean {
  if (h.kind === 'new') return !h.taken
  return h.addGtins.length + h.removeGtins.length > 0 || entriesOf(h).some(([, e]) => !e.clash)
}

/** Whether a person has to decide something about it. */
export const needsChoice = (h: HeldEdit): boolean =>
  h.kind === 'new' ? h.taken : entriesOf(h).some(([, e]) => e.clash)

/** To be held before it is sent: from then on the server may have it, whether it answers or not. */
export function markTried(h: HeldEdit): HeldEdit {
  if (h.kind === 'new') {
    const item = JSON.stringify(h.item)
    const known = h.tried.some((t) => JSON.stringify(t) === item)
    return known ? h : { ...h, tried: [...h.tried, h.item] }
  }
  const fields = entriesOf(h).map(([f, e]): [EditField, FieldEdit] => [
    f,
    e.clash ? e : { ...e, from: union(e.from, [e.to]) },
  ])
  return { ...h, fields: Object.fromEntries(fields) }
}

export interface Decision {
  /** The fields to write; the whole item when `create`. Null when the server has it all. */
  readonly write: Partial<StoredItem> | null
  readonly create: boolean
  /** For a price in `write` that was set by hand: what its stamp is worked out from. */
  readonly priced: PriceSet | null
  /** What stays held after the write: what a person has to decide. */
  readonly left: HeldEdit | null
  /** The item is not on the server, so there is nothing to edit. */
  readonly gone: boolean
}

const isBlank = (field: EditField, v: FieldValue): boolean =>
  v === null || v === '' || (field === 'priceMinor' && v === 0)

/**
 * The same item made on both devices, or one that landed with no answer and was edited since. What
 * one left empty is filled, the rest is compared.
 */
function asChange(mine: HeldNew, server: StoredItem): HeldChange {
  const fields: Partial<Record<EditField, FieldEdit>> = {}
  for (const f of FIELDS) {
    const to = valueOf(mine.item, f)
    const theirs = valueOf(server, f)
    const sent = mine.tried.map((t) => valueOf(t, f))
    if (to === theirs || (isBlank(f, to) && !sent.includes(theirs))) continue
    const from = isBlank(f, theirs) ? union(sent, [theirs]) : sent
    fields[f] = { from, to, clash: false }
  }
  const addGtins = without(mine.item.gtins, server.gtins)
  const sent = union(...mine.tried.map((t) => t.gtins))
  const removeGtins = without(sent, mine.item.gtins)
  const priced = mine.priced ?? { at: mine.at, over: null }
  return { kind: 'change', at: mine.at, priced, fields, addGtins, removeGtins }
}

/** Whether the item under its code on the server can be this one, and not another device's. */
const isSameItem = (held: HeldNew, server: StoredItem): boolean =>
  [held.item, ...held.tried].some((i) => i.nameAr.trim() === server.nameAr.trim())

/** What to write, given what the server holds right now. */
export function decide(held: HeldEdit, server: StoredItem | null): Decision {
  if (held.kind === 'new') {
    const { item, priced } = held
    const none = { write: null, create: false, priced: null, gone: false }
    if (held.taken) return { ...none, left: held }
    if (server === null) return { ...none, write: item, create: true, priced, left: null }
    if (isSameItem(held, server)) return decide(asChange(held, server), server)
    return { ...none, left: { ...held, taken: true } }
  }
  if (server === null) return { write: null, create: false, priced: null, left: null, gone: true }
  const write: Partial<Record<EditField, FieldValue>> = {}
  const clashes: Partial<Record<EditField, FieldEdit>> = {}
  for (const [f, e] of entriesOf(held)) {
    const theirs = valueOf(server, f)
    if (e.clash) clashes[f] = e
    // Written also when it is the same value: a price set again is stamped again.
    else if (e.from.includes(theirs)) write[f] = e.to
    else if (theirs !== e.to) clashes[f] = { ...e, clash: true }
  }
  const gtins = union(without(server.gtins, held.removeGtins), held.addGtins)
  const sameGtins =
    gtins.length === server.gtins.length && gtins.every((g, i) => g === server.gtins[i])
  const patch = {
    ...(write as Partial<StoredItem>),
    ...(sameGtins ? {} : { gtins }),
  }
  return {
    write: Object.keys(patch).length > 0 ? patch : null,
    create: false,
    priced: write.priceMinor === undefined ? null : held.priced,
    left: orNothing({ ...held, fields: clashes, addGtins: [], removeGtins: [] }),
    gone: false,
  }
}

/**
 * What is held once the server answered for `sent`, of which `left` stays. `now` may have moved
 * on while it was sent: what was typed since is kept, over the value that has just landed.
 */
export function afterSend(
  now: HeldEdit | null,
  sent: HeldEdit,
  left: HeldEdit | null,
): HeldEdit | null {
  if (now === null) return null
  if (sent.kind === 'new') {
    if (now.kind !== 'new') return now
    if (left?.kind === 'new') return { ...now, taken: true }
    const since = { ...changeOf(sent.item, now.item, now.at), priced: now.priced }
    const real = entriesOf(since).filter(([, e]) => !e.from.includes(e.to))
    return mergeHeld(left, { ...since, fields: Object.fromEntries(real) })
  }
  if (now.kind !== 'change') return now
  const clashes = left?.kind === 'change' ? left.fields : {}
  const fields: Partial<Record<EditField, FieldEdit>> = {}
  for (const [f, e] of entriesOf(now)) {
    const was = sent.fields[f]
    const same = was !== undefined && was.to === e.to && was.from.length === e.from.length
    const kept = same ? clashes[f] : e
    if (kept) fields[f] = kept
  }
  return orNothing({
    ...now,
    fields,
    addGtins: without(now.addGtins, sent.addGtins),
    removeGtins: without(now.removeGtins, sent.removeGtins),
  })
}

/** A person picked: this device's value, over `theirs` that they were shown, or the other one. */
export function resolveField(
  held: HeldEdit,
  field: EditField,
  pick: 'mine' | 'theirs',
  theirs: FieldValue,
  at: number,
): HeldEdit | null {
  if (held.kind !== 'change') return held
  const { [field]: edit, ...rest } = held.fields
  if (edit === undefined) return held
  if (pick === 'theirs') return orNothing({ ...held, fields: rest })
  const mine = { ...edit, from: union(edit.from, [theirs]), clash: false }
  const priced = field === 'priceMinor' ? { at, over: held.priced?.over ?? null } : held.priced
  return { ...held, priced, fields: { ...rest, [field]: mine } }
}

/**
 * What is held, seen against the server's items: a clash ends by itself when the server comes to
 * hold this device's value, and a new item steps aside as soon as its code shows another item, so
 * that an edit of that one never goes into it.
 */
export function followItems(held: HeldEdits, items: readonly Item[]): HeldEdits {
  const byCode = new Map(items.map((i) => [i.code, i]))
  let moved = false
  const out: Record<string, HeldEdit> = {}
  for (const [code, h] of Object.entries(held)) {
    const item = byCode.get(code)
    let next: HeldEdit | null = h
    if (item && h.kind === 'change') {
      const open = entriesOf(h).filter(([f, e]) => !(e.clash && valueOf(item, f) === e.to))
      if (open.length < entriesOf(h).length) {
        moved = true
        next = orNothing({ ...h, fields: Object.fromEntries(open) })
      }
    }
    if (item && h.kind === 'new' && !h.taken && !isSameItem(h, item)) {
      moved = true
      out[takenKey(code)] = { ...h, taken: true }
    } else if (next) out[code] = next
  }
  return moved ? out : held
}

/** The catalogue as this device should show it: with what was typed here and is not sent yet. */
export function withHeld(items: readonly Item[], held: HeldEdits): readonly Item[] {
  if (Object.keys(held).length === 0) return items
  const known = new Set(items.map((i) => i.code))
  const edited = items.map((item): Item => {
    const h = held[item.code]
    if (h?.kind !== 'change') return item
    const price = h.fields.priceMinor
    const stamp = price && !price.clash ? { priceSetAt: new Date(h.priced?.at ?? h.at) } : {}
    return { ...item, ...changed(item, h), ...stamp }
  })
  const made = Object.values(held).flatMap((h): Item[] =>
    h.kind === 'new' && !h.taken && !known.has(h.item.code)
      ? [
          {
            ...h.item,
            ...(h.priced ? { priceSetAt: new Date(h.priced.at) } : {}),
            updatedAt: new Date(h.at),
          },
        ]
      : [],
  )
  return [...edited, ...made]
}
