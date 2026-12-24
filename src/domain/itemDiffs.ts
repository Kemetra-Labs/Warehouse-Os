/**
 * What a file (the workbook, a backup) says of an item, against what the program holds. Nothing
 * here decides: a difference stays as the program has it until a person takes the file's value.
 */
import { FIELD_LABELS, valueOf, type EditField, type FieldValue } from './itemEdits'
import type { StoredItem } from './items'
import type { Item } from './types'

export type DiffField = EditField | 'gtins'

export interface FieldDiff {
  readonly field: DiffField
  readonly here: FieldValue
  readonly file: FieldValue
  /** A barcode that another item already has. */
  readonly heldBy?: string
}

export interface ItemDiff {
  /** As the program shows it. */
  readonly item: Item
  readonly fields: readonly FieldDiff[]
}

type FileItem = Partial<StoredItem> & Pick<StoredItem, 'code'>

const FIELDS = Object.keys(FIELD_LABELS) as EditField[]

const clean = (v: FieldValue): FieldValue =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v

/** An empty cell says nothing about the item: it is not a wish to clear the field. */
const isEmptyCell = (field: EditField, v: FieldValue): boolean =>
  v === null || v === '' || (field === 'priceMinor' && v === 0)

function pairs(
  file: readonly FileItem[],
  here: readonly Item[],
  diff: (file: FileItem, item: Item) => readonly FieldDiff[],
): ItemDiff[] {
  const byCode = new Map(here.map((i) => [i.code, i]))
  return file.flatMap((f) => {
    const item = byCode.get(f.code)
    const fields = item ? diff(f, item) : []
    return item && fields.length > 0 ? [{ item, fields }] : []
  })
}

/**
 * The items of the workbook that the program already has with other details. `here` carries the
 * price in use. The workbook holds one barcode an item, so only one the item lacks is a difference.
 * `blanks` names, by item code, the fields whose cell was empty though the item has a value there.
 */
export function workbookDiffs(
  file: readonly FileItem[],
  here: readonly Item[],
  blanks: Readonly<Record<string, readonly EditField[]>> = {},
): ItemDiff[] {
  return pairs(file, here, (f, item) => {
    const fields = FIELDS.flatMap((field): FieldDiff[] => {
      if (f[field] === undefined || blanks[f.code]?.includes(field)) return []
      const [mine, theirs] = [valueOf(item, field), valueOf(f, field)]
      if (isEmptyCell(field, theirs) || clean(mine) === clean(theirs)) return []
      return [{ field, here: mine, file: theirs }]
    })
    const gtins = (f.gtins ?? [])
      .filter((g) => !item.gtins.includes(g))
      .map((g): FieldDiff => {
        const holder = here.find((i) => i.code !== item.code && i.gtins.includes(g))
        return {
          field: 'gtins',
          here: item.gtins.join('، '),
          file: g,
          ...(holder ? { heldBy: holder.code } : {}),
        }
      })
    return [...fields, ...gtins]
  })
}

/** The items of a backup that were edited since. Both sides are whole items as stored. */
export function backupDiffs(file: readonly FileItem[], here: readonly Item[]): ItemDiff[] {
  return pairs(file, here, (f, item) => {
    const fields = FIELDS.flatMap((field): FieldDiff[] => {
      const [mine, theirs] = [valueOf(item, field), valueOf(f, field)]
      return mine === theirs ? [] : [{ field, here: mine, file: theirs }]
    })
    const [mine, theirs] = [item.gtins, f.gtins ?? []].map((g) => [...g].sort().join('، '))
    if (mine === theirs) return fields
    return [...fields, { field: 'gtins', here: mine ?? '', file: theirs ?? '' }]
  })
}

/**
 * Names one choice, with both values in it: when the program's value changes after a choice was
 * made, that choice was about something else and no longer counts.
 */
export const pickKey = (code: string, d: FieldDiff): string =>
  JSON.stringify([code, d.field, d.here, d.file])

export type Picks = ReadonlySet<string>

export const pickedOf = (diff: ItemDiff, picks: Picks): readonly FieldDiff[] =>
  diff.fields.filter((f) => picks.has(pickKey(diff.item.code, f)))

/** What the picked values change in the item. A picked barcode is added to the ones it has. */
export function pickedPatch(diff: ItemDiff, picks: Picks): Partial<StoredItem> {
  const picked = pickedOf(diff, picks)
  const fields = picked.filter((f) => f.field !== 'gtins').map((f) => [f.field, f.file])
  const gtins = picked.filter((f) => f.field === 'gtins').map((f) => String(f.file))
  return {
    ...(Object.fromEntries(fields) as Partial<StoredItem>),
    ...(gtins.length > 0 ? { gtins: [...diff.item.gtins, ...gtins] } : {}),
  }
}

export interface PageClash {
  readonly code: string
  readonly page: number
  readonly other: string
}

/** Picked pages that another item would still have: a page belongs to one item. */
export function pageClashes(
  diffs: readonly ItemDiff[],
  picks: Picks,
  items: readonly Item[],
): PageClash[] {
  const moved = new Map(
    diffs.flatMap((d) => {
      const { page } = pickedPatch(d, picks)
      return page === undefined ? [] : [[d.item.code, page] as const]
    }),
  )
  return [...moved].flatMap(([code, page]) => {
    const other = items.find((i) => i.code !== code && (moved.get(i.code) ?? i.page) === page)
    return other ? [{ code, page, other: other.code }] : []
  })
}
