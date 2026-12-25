import type { BackupDraft, BackupEntry, BackupItem, BackupSettings } from '../excel/readBackup'
import type { InvoicePage } from '../domain/invoicePages'
import type { Kit } from '../domain/kits'
import type { Order, PastOrder } from '../domain/orders'
import type { ParityWeek } from '../domain/parityWeeks'
import type { Settlement } from '../domain/missing'
import type { SmallPhoto } from '../domain/photos'
import type { SignedPage } from '../domain/signedPapers'
import { chunk, MAX_BATCH_OPS, type ImportProgress, type PlannedOp } from './importWriter'

export interface RestoreContext {
  /** The signed-in owner: the rules require every new entry's `createdBy` to be this uid. */
  readonly uid: string
}

export interface RestorePlan {
  /** Items, then entries, then cancels (their targets must exist first), then drafts. */
  readonly batches: readonly (readonly PlannedOp[])[]
  readonly itemsToWrite: number
  readonly entriesToWrite: number
  readonly movementsToWrite: number
  readonly draftsToWrite: number
  readonly photosToWrite: number
  /** Photos left out because the database's rules do not take them yet. */
  readonly photosRefused: number
  readonly ordersToWrite: number
  /** As with the photos. */
  readonly ordersRefused: number
  readonly pastOrdersToWrite: number
  /** As with the photos. */
  readonly pastOrdersRefused: number
  readonly kitsToWrite: number
  /** As with the photos. */
  readonly kitsRefused: number
  readonly settlementsToWrite: number
  /** As with the photos. */
  readonly settlementsRefused: number
  readonly parityWeeksToWrite: number
  /** As with the photos. */
  readonly parityWeeksRefused: number
  readonly itemsSkipped: number
  readonly movementsSkipped: number
  /** Written before the documents; null when there is nothing to add. */
  readonly settings: SettingsPatch | null
  /** The items and entries that will be written. */
  readonly added: {
    readonly items: readonly BackupItem[]
    readonly entries: readonly BackupEntry[]
  }
  /** Documents the database holds and the backup does not. They stay. */
  readonly entriesOnlyHere: number
}

/** What `settings/app` lacks, merged into it. The exported ids are added to the ones there. */
export interface SettingsPatch {
  readonly coverageMonths?: number
  readonly defaultReorder?: number
  readonly lastLedgerExportAt?: Date
  readonly workbookImport?: {
    readonly importedAt: Date
    readonly movementCount: number
    readonly fileName: string
  }
  readonly addExportedIds: readonly string[]
}

/** What the server's `settings/app` already holds. */
export interface ExistingSettings {
  /** The names of its fields that have a value. */
  readonly fields: ReadonlySet<string>
  readonly exportedIds: ReadonlySet<string>
}

export interface RestoreData {
  readonly items: readonly BackupItem[]
  readonly entries: readonly BackupEntry[]
  readonly drafts: readonly BackupDraft[]
  readonly photos?: readonly SmallPhoto[]
  readonly orders?: readonly Order[]
  readonly pastOrders?: readonly PastOrder[]
  readonly kits?: readonly Kit[]
  readonly settlements?: readonly Settlement[]
  readonly parityWeeks?: readonly ParityWeek[]
  readonly settings: BackupSettings | null
}

export interface Existing {
  readonly itemCodes: ReadonlySet<string>
  readonly entryIds: ReadonlySet<string>
  readonly draftIds: ReadonlySet<string>
  /** Items that have a photo. Null when the database does not take photos (older rules). */
  readonly photoCodes?: ReadonlySet<string> | null
  /** Items that have an order. Null as above. */
  readonly orderCodes?: ReadonlySet<string> | null
  /** The ids of the orders put away. Null as above. */
  readonly pastOrderIds?: ReadonlySet<string> | null
  /** The ids of the kits. Null as above. */
  readonly kitIds?: ReadonlySet<string> | null
  /** The ids of the settlements. Null as above. */
  readonly settlementIds?: ReadonlySet<string> | null
  /** The weeks compared with the workbook. Null as above. */
  readonly parityWeekIds?: ReadonlySet<string> | null
  readonly settings: ExistingSettings
}

export interface RestoreInput extends RestoreData {
  readonly existing: Existing
  readonly ctx: RestoreContext
}

const ENTRIES_PER_BATCH = 5

const asDate = (ms: number | null): Date | null => (ms !== null && ms > 0 ? new Date(ms) : null)

/** Only what is missing: a setting the database already holds is never overwritten. */
export function planSettings(
  backup: BackupSettings | null,
  existing: ExistingSettings,
): SettingsPatch | null {
  if (backup === null) return null
  const lacks = (field: string): boolean => !existing.fields.has(field)
  const exportedAt = asDate(backup.lastLedgerExportAtMs)
  const imported = backup.workbookImport
  const patch: SettingsPatch = {
    ...(lacks('coverageMonths') ? { coverageMonths: backup.coverageMonths } : {}),
    ...(lacks('defaultReorder') ? { defaultReorder: backup.defaultReorder } : {}),
    ...(lacks('lastLedgerExportAt') && exportedAt ? { lastLedgerExportAt: exportedAt } : {}),
    ...(lacks('workbookImport') && imported
      ? {
          workbookImport: {
            importedAt: new Date(imported.importedAtMs),
            movementCount: imported.movementCount,
            fileName: imported.fileName,
          },
        }
      : {}),
    addExportedIds: backup.lastLedgerExportedIds.filter((id) => !existing.exportedIds.has(id)),
  }
  return Object.keys(patch).length === 1 && patch.addExportedIds.length === 0 ? null : patch
}

/** The patch without the fields that got a value since it was planned. */
export function stillMissing(patch: SettingsPatch, fields: ReadonlySet<string>): SettingsPatch {
  const { addExportedIds, ...values } = patch
  const missing = Object.entries(values).filter(([name]) => !fields.has(name))
  return { ...Object.fromEntries(missing), addExportedIds }
}

function itemOp(item: BackupItem): PlannedOp {
  const { priceSetAtMs, ...rest } = item
  return {
    collection: 'items',
    id: item.code,
    data: { ...rest, priceSetAt: asDate(priceSetAtMs) },
    stamp: 'updatedAt',
    movements: 0,
  }
}

/**
 * The entry as it was, authored by the restorer (the rules require it), with the time it was
 * first posted kept in `originalPostedAt`: the rules only accept the write time as `postedAt`.
 */
function entryOp(entry: BackupEntry, ctx: RestoreContext): PlannedOp {
  const { id, postedAtMs, originalPostedAtMs, ...rest } = entry
  return {
    collection: 'entries',
    id,
    data: {
      ...rest,
      createdBy: ctx.uid,
      originalPostedAt: asDate(originalPostedAtMs ?? postedAtMs),
    },
    stamp: 'postedAt',
    movements: entry.movements.length,
  }
}

/** A small photo is some 20 KB, and one commit takes 10 MB at most. */
const PHOTOS_PER_BATCH = 50

function photoOps(photos: readonly SmallPhoto[], input: RestoreInput): PlannedOp[] {
  const { photoCodes = new Set<string>() } = input.existing
  if (photoCodes === null) return []
  // Only of an item that will be there.
  const codes = new Set([...input.existing.itemCodes, ...input.items.map((i) => i.code)])
  return photos
    .filter((p) => codes.has(p.itemCode) && !photoCodes.has(p.itemCode))
    .map((p) => ({
      collection: 'photos',
      id: p.itemCode,
      data: { ...p },
      stamp: 'updatedAt',
      movements: 0,
    }))
}

function orderOps(orders: readonly Order[], input: RestoreInput): PlannedOp[] {
  const { orderCodes = new Set<string>() } = input.existing
  if (orderCodes === null) return []
  const codes = new Set([...input.existing.itemCodes, ...input.items.map((i) => i.code)])
  return orders
    .filter((o) => codes.has(o.itemCode) && !orderCodes.has(o.itemCode))
    .map((order) => ({
      collection: 'orders',
      id: order.itemCode,
      data: { ...order },
      stamp: null,
      movements: 0,
    }))
}

function pastOrderOps(rows: readonly PastOrder[], input: RestoreInput): PlannedOp[] {
  const { pastOrderIds = new Set<string>() } = input.existing
  if (pastOrderIds === null) return []
  return rows
    .filter((o) => !pastOrderIds.has(o.id))
    .map((o) => ({ collection: 'pastOrders', id: o.id, data: { ...o }, stamp: null, movements: 0 }))
}

function kitOps(kits: readonly Kit[], input: RestoreInput): PlannedOp[] {
  const { kitIds = new Set<string>() } = input.existing
  if (kitIds === null) return []
  return kits
    .filter((k) => !kitIds.has(k.id))
    .map((kit) => ({ collection: 'kits', id: kit.id, data: { ...kit }, stamp: null, movements: 0 }))
}

function settlementOps(rows: readonly Settlement[], input: RestoreInput): PlannedOp[] {
  const { settlementIds = new Set<string>() } = input.existing
  if (settlementIds === null) return []
  return rows
    .filter((s) => !settlementIds.has(s.id))
    .map((s) => ({
      collection: 'settlements',
      id: s.id,
      data: { ...s },
      stamp: null,
      movements: 0,
    }))
}

function parityWeekOps(rows: readonly ParityWeek[], input: RestoreInput): PlannedOp[] {
  const { parityWeekIds = new Set<string>() } = input.existing
  if (parityWeekIds === null) return []
  return rows
    .filter((w) => !parityWeekIds.has(w.id))
    .map((w) => ({
      collection: 'parityWeeks',
      id: w.id,
      data: { ...w },
      stamp: null,
      movements: 0,
    }))
}

/** Each draft write makes the rules look up its entry, and one batch may look up 20 at most. */
const DRAFTS_PER_BATCH = 10
/**
 * Pure planner. What the database already holds is skipped, never rewritten: items may have been
 * edited since the backup, and entries are create-only. A draft whose document was posted (in the
 * database or in this backup) is left out.
 */
export function planRestore(input: RestoreInput): RestorePlan {
  const { items, entries, drafts, existing, ctx } = input
  const newItems = items.filter((i) => !existing.itemCodes.has(i.code))
  const itemOps = newItems.map(itemOp)
  const missing = entries.filter((e) => !existing.entryIds.has(e.id))
  const plain = missing.filter((e) => e.kind !== 'cancel').map((e) => entryOp(e, ctx))
  const cancels = missing.filter((e) => e.kind === 'cancel').map((e) => entryOp(e, ctx))
  const inBackup = new Set(entries.map((e) => e.id))
  const posted = new Set([...existing.entryIds, ...inBackup])
  const draftOps = drafts
    .filter((d) => !existing.draftIds.has(d.id) && !posted.has(d.id))
    .map((d): PlannedOp => {
      const { id, ...data } = d
      return { collection: 'drafts', id, data, stamp: null, movements: 0 }
    })
  const photos = photoOps(input.photos ?? [], input)
  const orders = orderOps(input.orders ?? [], input)
  const pastOrders = pastOrderOps(input.pastOrders ?? [], input)
  const kits = kitOps(input.kits ?? [], input)
  const settlements = settlementOps(input.settlements ?? [], input)
  const parityWeeks = parityWeekOps(input.parityWeeks ?? [], input)
  const movementsToWrite = [...plain, ...cancels].reduce((sum, op) => sum + op.movements, 0)
  const movementsInBackup = entries.reduce((sum, e) => sum + e.movements.length, 0)
  return {
    batches: [
      ...chunk(itemOps, MAX_BATCH_OPS),
      ...chunk(plain, ENTRIES_PER_BATCH),
      ...chunk(cancels, ENTRIES_PER_BATCH),
      ...chunk(draftOps, DRAFTS_PER_BATCH),
      ...chunk(orders, MAX_BATCH_OPS),
      ...chunk(pastOrders, MAX_BATCH_OPS),
      ...chunk(kits, MAX_BATCH_OPS),
      ...chunk(settlements, MAX_BATCH_OPS),
      ...chunk(parityWeeks, MAX_BATCH_OPS),
      ...chunk(photos, PHOTOS_PER_BATCH),
    ],
    itemsToWrite: itemOps.length,
    entriesToWrite: plain.length + cancels.length,
    movementsToWrite,
    draftsToWrite: draftOps.length,
    photosToWrite: photos.length,
    photosRefused: existing.photoCodes === null ? (input.photos ?? []).length : 0,
    ordersToWrite: orders.length,
    ordersRefused: existing.orderCodes === null ? (input.orders ?? []).length : 0,
    pastOrdersToWrite: pastOrders.length,
    pastOrdersRefused: existing.pastOrderIds === null ? (input.pastOrders ?? []).length : 0,
    kitsToWrite: kits.length,
    kitsRefused: existing.kitIds === null ? (input.kits ?? []).length : 0,
    settlementsToWrite: settlements.length,
    settlementsRefused: existing.settlementIds === null ? (input.settlements ?? []).length : 0,
    parityWeeksToWrite: parityWeeks.length,
    parityWeeksRefused: existing.parityWeekIds === null ? (input.parityWeeks ?? []).length : 0,
    itemsSkipped: items.length - itemOps.length,
    movementsSkipped: movementsInBackup - movementsToWrite,
    settings: planSettings(input.settings, existing.settings),
    added: { items: newItems, entries: missing },
    entriesOnlyHere: [...existing.entryIds].filter((id) => !inBackup.has(id)).length,
  }
}

/** The side effects of a restore; the Firestore adapter implements it, tests fake it. */
export interface RestoreStore {
  existing(): Promise<Existing>
  commit(ops: readonly PlannedOp[]): Promise<void>
  /** The photos of invoices it holds. Null when the database does not take them (older rules). */
  invoicePages(): Promise<readonly InvoicePage[] | null>
  /** The photos of signed papers. As above. */
  signedPages(): Promise<readonly SignedPage[] | null>
  /** Merges the patch into `settings/app`. */
  mergeSettings(patch: SettingsPatch): Promise<void>
}

export type RestoreSummary = Omit<RestorePlan, 'batches'> & { readonly batchCount: number }

export class RestoreWriteError extends Error {
  constructor(cause: unknown) {
    super(
      'الاستعادة وقفت في النص. اتأكد من النت واضغط استعادة تاني، وهتكمل من حيث وقفت من غير تكرار.',
      { cause },
    )
    this.name = 'RestoreWriteError'
  }
}

export interface RunRestoreArgs extends RestoreData {
  readonly store: RestoreStore
  readonly ctx: RestoreContext
  readonly onProgress?: (p: ImportProgress) => void
}

const weight = (op: PlannedOp): number => (op.collection === 'entries' ? op.movements : 1)

async function plan(args: RunRestoreArgs): Promise<RestorePlan> {
  const existing = await args.store.existing()
  return planRestore({ ...args, existing })
}

/** What a restore would write, without writing: the confirmation screen shows it first. */
export async function previewRestore(args: RunRestoreArgs): Promise<RestoreSummary> {
  try {
    const { batches, ...counts } = await plan(args)
    return { ...counts, batchCount: batches.length }
  } catch (err) {
    throw new RestoreWriteError(err)
  }
}

/** Skips what exists, then writes batch by batch. A failed run is resumed by running it again. */
export async function runRestore(args: RunRestoreArgs): Promise<RestoreSummary> {
  try {
    const { batches, ...counts } = await plan(args)
    const totalOps = batches.flat().reduce((sum, op) => sum + weight(op), 0)
    let doneOps = 0
    args.onProgress?.({ doneOps, totalOps })
    // First: if the run stops halfway, rows pasted before are still never offered again.
    if (counts.settings) await args.store.mergeSettings(counts.settings)
    for (const batch of batches) {
      await args.store.commit(batch)
      doneOps += batch.reduce((sum, op) => sum + weight(op), 0)
      args.onProgress?.({ doneOps, totalOps })
    }
    return { ...counts, batchCount: batches.length }
  } catch (err) {
    throw new RestoreWriteError(err)
  }
}
