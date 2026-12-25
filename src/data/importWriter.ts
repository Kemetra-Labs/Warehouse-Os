import { cairoToday } from '../domain/dates'
import { importEntry } from '../domain/entry'
import type { NewMovement } from '../domain/types'
import type { ImportedItem, ImportedMovement } from '../excel/types'

/** Firestore allows 500 operations per batch; the items stay under it with a margin. */
export const MAX_BATCH_OPS = 450

/** Movements per import entry: one entry stays far below the 1 MiB document limit. */
export const IMPORT_CHUNK = 400

/** Import entries written per batch (each is one large document). */
const ENTRIES_PER_BATCH = 5

export type StampField = 'updatedAt' | 'postedAt'

/**
 * One document write. `data` carries no server timestamp: the Firestore adapter adds
 * `serverTimestamp()` under `stamp`, which keeps the planner pure and testable.
 */
export interface PlannedOp {
  readonly collection:
    | 'items'
    | 'entries'
    | 'drafts'
    | 'photos'
    | 'orders'
    | 'pastOrders'
    | 'kits'
    | 'settlements'
    | 'invoicePages'
    | 'invoiceFiles'
    | 'signedPages'
    | 'signedFiles'
    | 'parityWeeks'
  readonly id: string
  readonly data: Readonly<Record<string, unknown>>
  readonly stamp: StampField | null
  /** Movements inside, for progress and counts (0 for an item). */
  readonly movements: number
}

export interface WriterContext {
  readonly uid: string
  readonly deviceId: string
  readonly fileName: string
}

export interface ImportPlan {
  /** Item batches first, then entry batches. */
  readonly batches: readonly (readonly PlannedOp[])[]
  readonly itemsToWrite: number
  readonly movementsToWrite: number
  readonly itemsSkipped: number
  readonly movementsSkipped: number
}

export interface PlanInput {
  readonly items: readonly ImportedItem[]
  readonly movements: readonly ImportedMovement[]
  readonly existingItemCodes: ReadonlySet<string>
  /** Ids of the `import-*` entries the server already holds. */
  readonly existingEntryIds: ReadonlySet<string>
  readonly ctx: WriterContext
  /** The import day in Cairo: the business date of the import entries. */
  readonly today?: string
}

export function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** `import-001`, `import-002`, ...: fixed by the workbook's row order, so a resume skips them. */
export const importEntryId = (index: number): string =>
  `import-${String(index + 1).padStart(3, '0')}`

/** The stored movement: price = the item's, source = the workbook row. */
function movementData(m: ImportedMovement, priceMinor: number, ctx: WriterContext): NewMovement {
  return {
    type: m.type,
    itemCode: m.itemCode,
    qty: m.qty,
    businessDate: m.businessDate,
    priceMinor,
    batchNo: m.batchNo,
    expiry: m.expiry,
    docNumber: m.docNumber,
    reference: m.reference,
    note: m.note,
    supplier: m.supplier,
    source: { kind: 'import', id: null, row: m.row },
    substituteFor: null,
    reverses: null,
    reason: null,
    deviceId: ctx.deviceId,
    createdBy: ctx.uid,
  }
}

/** Pure planner. Items and import entries that already exist are skipped (resume, FR-004). */
export function planImport(input: PlanInput): ImportPlan {
  const { items, movements, existingItemCodes, existingEntryIds, ctx } = input
  const today = input.today ?? cairoToday()
  const price = new Map(items.map((i) => [i.code, i.priceMinor]))
  const itemOps = items
    .filter((i) => !existingItemCodes.has(i.code))
    .map((i): PlannedOp => ({
      collection: 'items',
      id: i.code,
      data: { ...i },
      stamp: 'updatedAt',
      movements: 0,
    }))
  const entryOps = chunk(movements, IMPORT_CHUNK)
    .map((rows, index): PlannedOp => {
      const planned = rows.map((m) => {
        const priceMinor = price.get(m.itemCode)
        if (priceMinor === undefined) throw new Error(`Unknown item ${m.itemCode} in ${m.id}`)
        return { id: m.id, data: movementData(m, priceMinor, ctx) }
      })
      return {
        collection: 'entries',
        id: importEntryId(index),
        data: importEntry(planned, today, ctx),
        stamp: 'postedAt',
        movements: rows.length,
      }
    })
    .filter((op) => !existingEntryIds.has(op.id))
  const movementsToWrite = entryOps.reduce((sum, op) => sum + op.movements, 0)
  return {
    batches: [...chunk(itemOps, MAX_BATCH_OPS), ...chunk(entryOps, ENTRIES_PER_BATCH)],
    itemsToWrite: itemOps.length,
    movementsToWrite,
    itemsSkipped: items.length - itemOps.length,
    movementsSkipped: movements.length - movementsToWrite,
  }
}

export interface ImportMark {
  readonly importedAtMs: number
}

/** The side effects of an import; the Firestore adapter implements it, tests fake it. */
export interface ImportStore {
  /** `settings/app.workbookImport` as the server holds it, or null. */
  readImportMark(): Promise<ImportMark | null>
  existingItemCodes(): Promise<ReadonlySet<string>>
  /** Ids of the existing `import-*` entries. */
  existingEntryIds(): Promise<ReadonlySet<string>>
  commit(ops: readonly PlannedOp[]): Promise<void>
  markImported(mark: { readonly movementCount: number; readonly fileName: string }): Promise<void>
}

export interface ImportProgress {
  readonly doneOps: number
  readonly totalOps: number
}

export interface ImportSummary extends Omit<ImportPlan, 'batches'> {
  readonly batchCount: number
}

export class AlreadyImportedError extends Error {
  readonly importedAtMs: number

  constructor(importedAtMs: number) {
    super('الملف اتستورد قبل كده')
    this.name = 'AlreadyImportedError'
    this.importedAtMs = importedAtMs
  }
}

export class ImportWriteError extends Error {
  constructor(cause: unknown) {
    super(
      'الاستيراد وقف في النص. اتأكد من النت واضغط استيراد تاني، وهيكمل من حيث وقف من غير تكرار.',
      { cause },
    )
    this.name = 'ImportWriteError'
  }
}

export interface RunImportArgs {
  readonly store: ImportStore
  readonly items: readonly ImportedItem[]
  readonly movements: readonly ImportedMovement[]
  readonly ctx: WriterContext
  readonly onProgress?: (p: ImportProgress) => void
}

/** Progress counts items and movements, so a large import entry moves the bar as it should. */
const weight = (op: PlannedOp): number => (op.collection === 'items' ? 1 : op.movements)

/**
 * Refuses when already imported, skips what exists, writes batch by batch, and writes the
 * `workbookImport` mark only after the last batch succeeded (so a failure can be resumed).
 */
export async function runImport(args: RunImportArgs): Promise<ImportSummary> {
  const { store, items, movements, ctx, onProgress } = args
  try {
    const mark = await store.readImportMark()
    if (mark) throw new AlreadyImportedError(mark.importedAtMs)
    const [existingItemCodes, existingEntryIds] = await Promise.all([
      store.existingItemCodes(),
      store.existingEntryIds(),
    ])
    const { batches, ...counts } = planImport({
      items,
      movements,
      existingItemCodes,
      existingEntryIds,
      ctx,
    })
    const totalOps = counts.itemsToWrite + counts.movementsToWrite
    let doneOps = 0
    onProgress?.({ doneOps, totalOps })
    for (const batch of batches) {
      await store.commit(batch)
      doneOps += batch.reduce((sum, op) => sum + weight(op), 0)
      onProgress?.({ doneOps, totalOps })
    }
    await store.markImported({ movementCount: movements.length, fileName: ctx.fileName })
    return { ...counts, batchCount: batches.length }
  } catch (err) {
    if (err instanceof AlreadyImportedError) throw err
    throw new ImportWriteError(err)
  }
}
