import type { BackupDraft, BackupEntry, BackupItem } from '../excel/readBackup'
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
  readonly itemsSkipped: number
  readonly movementsSkipped: number
}

export interface RestoreData {
  readonly items: readonly BackupItem[]
  readonly entries: readonly BackupEntry[]
  readonly drafts: readonly BackupDraft[]
}

export interface Existing {
  readonly itemCodes: ReadonlySet<string>
  readonly entryIds: ReadonlySet<string>
  readonly draftIds: ReadonlySet<string>
}

export interface RestoreInput extends RestoreData {
  readonly existing: Existing
  readonly ctx: RestoreContext
}

const ENTRIES_PER_BATCH = 5

const asDate = (ms: number | null): Date | null => (ms !== null && ms > 0 ? new Date(ms) : null)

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

/**
 * Pure planner. What the database already holds is skipped, never rewritten: items may have been
 * edited since the backup, and entries are create-only. A draft whose document was posted (in the
 * database or in this backup) is left out.
 */
export function planRestore(input: RestoreInput): RestorePlan {
  const { items, entries, drafts, existing, ctx } = input
  const itemOps = items.filter((i) => !existing.itemCodes.has(i.code)).map(itemOp)
  const missing = entries.filter((e) => !existing.entryIds.has(e.id))
  const plain = missing.filter((e) => e.kind !== 'cancel').map((e) => entryOp(e, ctx))
  const cancels = missing.filter((e) => e.kind === 'cancel').map((e) => entryOp(e, ctx))
  const posted = new Set([...existing.entryIds, ...entries.map((e) => e.id)])
  const draftOps = drafts
    .filter((d) => !existing.draftIds.has(d.id) && !posted.has(d.id))
    .map((d): PlannedOp => {
      const { id, ...data } = d
      return { collection: 'drafts', id, data, stamp: null, movements: 0 }
    })
  const movementsToWrite = [...plain, ...cancels].reduce((sum, op) => sum + op.movements, 0)
  const movementsInBackup = entries.reduce((sum, e) => sum + e.movements.length, 0)
  return {
    batches: [
      ...chunk(itemOps, MAX_BATCH_OPS),
      ...chunk(plain, ENTRIES_PER_BATCH),
      ...chunk(cancels, ENTRIES_PER_BATCH),
      ...chunk(draftOps, MAX_BATCH_OPS),
    ],
    itemsToWrite: itemOps.length,
    entriesToWrite: plain.length + cancels.length,
    movementsToWrite,
    itemsSkipped: items.length - itemOps.length,
    movementsSkipped: movementsInBackup - movementsToWrite,
  }
}

/** The side effects of a restore; the Firestore adapter implements it, tests fake it. */
export interface RestoreStore {
  existing(): Promise<Existing>
  commit(ops: readonly PlannedOp[]): Promise<void>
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
