import { z } from 'zod'

/** Movement types, exactly as written in the workbook. */
export const MOVEMENT_TYPES = {
  ADD: 'إضافة',
  ISSUE: 'صرف',
  RETURN: 'مرتجع',
  ADJUST: 'تسوية',
} as const

export const MOVEMENT_TYPE_LIST = ['إضافة', 'صرف', 'مرتجع', 'تسوية'] as const

/** Stock status labels, exactly as shown to the user (em dash in the first one). */
export const STATUS_LABELS = {
  OVERDRAWN: 'تجاوز — رصيد سالب',
  OUT: 'نافد',
  REORDER: 'يحتاج طلب',
  AVAILABLE: 'متاح',
} as const

export const UNSPECIFIED_BATCH_LABEL = 'تشغيلة غير محددة'

export const ITEM_CODE_PATTERN = /^[A-Z]{3}-\d{2,3}$/
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const EXPIRY_PATTERN = /^\d{4}-\d{2}(-\d{2})?$/

/** A server timestamp: a Firestore Timestamp, a Date, or the write-time sentinel. Opaque here. */
const timestamp = z.custom<object>((v) => typeof v === 'object' && v !== null)

const minor = z.number().int()
const nullableString = z.string().nullable().default(null)

export const itemSchema = z.object({
  code: z.string().regex(ITEM_CODE_PATTERN),
  page: z.number().int().min(1),
  category: z.string().min(1),
  nameAr: z.string().min(1),
  nameEn: z.string().default(''),
  material: z.string().default(''),
  size: z.string().default(''),
  unit: z.string().default('قطعة'),
  supplier: z.string().default(''),
  gtins: z.array(z.string().regex(/^(\d{8}|\d{13})$/)).default([]),
  authorityCode: z
    .string()
    .regex(/^\d{8,9}$/)
    .nullable()
    .default(null),
  /** The item's own price: from the workbook import or a manual edit. */
  priceMinor: minor.min(0),
  /**
   * When `priceMinor` was last set by hand (absent for an imported price). The price in use is
   * derived: the latest of this and the latest non-cancelled purchase in the ledger.
   */
  priceSetAt: timestamp.nullish(),
  reorderManual: z.number().int().nullable().default(null),
  /** The shelf or cupboard it is kept in. Absent until one is set; empty once taken off. */
  location: z.string().optional(),
  active: z.boolean().default(true),
  updatedAt: timestamp,
})
export type Item = z.infer<typeof itemSchema>

export const movementSourceSchema = z.object({
  kind: z.enum(['import', 'receipt', 'issue', 'manual', 'count']),
  id: z.string().nullable(),
  row: z.number().int().optional(),
})
export type MovementSource = z.infer<typeof movementSourceSchema>

/** The stored fields of a movement, before the quantity rule. */
export const movementBaseSchema = z.object({
  type: z.enum(MOVEMENT_TYPE_LIST),
  itemCode: z.string().min(1),
  qty: z.number().int(),
  businessDate: z.string().regex(DATE_PATTERN),
  postedAt: timestamp,
  priceMinor: minor.min(0),
  batchNo: nullableString,
  expiry: z.string().regex(EXPIRY_PATTERN).nullable().default(null),
  docNumber: nullableString,
  reference: nullableString,
  note: nullableString,
  supplier: nullableString,
  source: movementSourceSchema,
  substituteFor: z
    .object({ itemCode: z.string().min(1), qty: z.number().int() })
    .nullable()
    .default(null),
  reverses: nullableString,
  reason: nullableString,
  deviceId: z.string().min(1),
  createdBy: z.string().min(1),
})

/** Every quantity is non-zero; only a تسوية may be negative. */
export const validQty = (m: { readonly type: string; readonly qty: number }): boolean =>
  m.qty !== 0 && (m.type === MOVEMENT_TYPES.ADJUST || m.qty > 0)

const QTY_RULE = { message: 'qty must be > 0 (signed non-zero for تسوية)', path: ['qty'] }

export const movementSchema = movementBaseSchema.refine(validQty, QTY_RULE)
export type Movement = z.infer<typeof movementSchema>

/** A movement before the server stamps `postedAt`. */
export type NewMovement = Omit<Movement, 'postedAt'>

const docStatus = z.enum(['draft', 'posted', 'cancelled'])

export const receiptLineSchema = z.object({
  n: z.number().int().min(1),
  itemCode: z.string().nullable(),
  scannedGtin: z.string().nullable(),
  authorityCode: nullableString,
  batchNo: z.string().nullable(),
  mfgDate: nullableString,
  expiry: z.string().nullable(),
  invoicedQty: z.number().int().min(0),
  countedQty: z.number().int().min(0),
  priceMinor: minor.min(0),
  prevPriceMinor: minor.min(0),
  diffReason: z.string().nullable(),
  expiredReason: nullableString,
})
export type ReceiptLine = z.infer<typeof receiptLineSchema>

export const receiptSchema = z.object({
  status: docStatus,
  supplier: z.string(),
  deliveryNo: z.string(),
  invoiceNo: z.string(),
  invoiceDate: nullableString,
  supplyRequestNo: nullableString,
  supplyOrderNo: nullableString,
  businessDate: z.string().regex(DATE_PATTERN),
  lines: z.array(receiptLineSchema),
  postedAt: timestamp.nullable().default(null),
  cancelledAt: timestamp.nullable().default(null),
  cancelReason: z.string().nullable().default(null),
})
export type Receipt = z.infer<typeof receiptSchema>

export const issuedLineSchema = z.object({
  n: z.number().int().min(1),
  itemCode: z.string().min(1),
  qty: z.number().int().min(1),
  batchNo: z.string().nullable(),
  expiry: z.string().nullable(),
  forItemCode: z.string().nullable(),
  negativeReason: z.string().nullable(),
})
export type IssuedLine = z.infer<typeof issuedLineSchema>

export const issueBatchSchema = z.object({
  number: z.number().int().min(1),
  status: docStatus,
  rep: z.string(),
  businessDate: z.string().regex(DATE_PATTERN),
  permits: z.array(z.string()),
  requested: z.array(
    z.object({
      itemCode: z.string().min(1),
      qty: z.number().int().min(1),
      priceMinor: minor.min(0),
    }),
  ),
  requestedValueMinor: minor.default(0),
  issuedValueMinor: minor.default(0),
  issued: z.array(issuedLineSchema),
  postedAt: timestamp.nullable().default(null),
  cancelledAt: timestamp.nullable().default(null),
  cancelReason: z.string().nullable().default(null),
})
export type IssueBatch = z.infer<typeof issueBatchSchema>

/** One item of a stock count. A null count is an item that was cleared: uncounted, not zero. */
export const countLineSchema = z.object({
  itemCode: z.string().min(1),
  countedQty: z.number().int().min(0).nullable(),
  /** The ledger's balance at the moment of counting. */
  bookQty: z.number().int(),
  /** Which movements that balance was made of (see `bookMark`): how many, and a sum over ids. */
  bookMoves: z.number().int().min(0),
  bookSum: z.number().int().min(0),
  priceMinor: minor.min(0),
  countedAtMs: z.number().int().min(0),
  /** Why the count differs from the book. */
  reason: nullableString,
})
export type CountLine = z.infer<typeof countLineSchema>

/** A stock count: the day, the category (empty for the whole store) and the items counted. */
export const countBodySchema = z.object({
  businessDate: z.string().regex(DATE_PATTERN),
  scope: z.string(),
  lines: z.array(countLineSchema),
})
export type CountBody = z.infer<typeof countBodySchema>

/** The most items one count can hold, as the rules have it. */
export const MAX_COUNT_LINES = 500

export const settingsSchema = z.object({
  coverageMonths: z.number().positive().default(1.5),
  defaultReorder: z.number().int().min(0).default(5),
  lastBackupAt: timestamp.nullable().default(null),
  lastLedgerExportAt: timestamp.nullable().default(null),
  lastLedgerExportedIds: z.array(z.string()).default([]),
  workbookImport: z
    .object({
      importedAt: timestamp,
      movementCount: z.number().int().min(0),
      fileName: z.string(),
    })
    .nullable()
    .default(null),
})
export type Settings = z.infer<typeof settingsSchema>

/** Where every posted document lives: one immutable journal entry, created once. */
export const ENTRY_KINDS = ['receipt', 'issue', 'manual', 'cancel', 'import', 'count'] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

/** A movement as an entry holds it: its own id, and no `postedAt` (the entry has it). */
export const entryMovementSchema = movementBaseSchema
  .omit({ postedAt: true })
  .extend({ id: z.string().min(1) })
  .refine(validQty, QTY_RULE)
export type EntryMovement = z.infer<typeof entryMovementSchema>

/** A receipt as posted: the header and lines, frozen. Status comes from the ledger. */
export const receiptBodySchema = receiptSchema.omit({
  status: true,
  postedAt: true,
  cancelledAt: true,
  cancelReason: true,
})
export type ReceiptBody = z.infer<typeof receiptBodySchema>

/** An issue batch as posted, with its snapshotted prices and values. */
export const issueBodySchema = issueBatchSchema.omit({
  status: true,
  postedAt: true,
  cancelledAt: true,
  cancelReason: true,
})
export type IssueBody = z.infer<typeof issueBodySchema>

export const entrySchema = z.object({
  kind: z.enum(ENTRY_KINDS),
  businessDate: z.string().regex(DATE_PATTERN),
  postedAt: timestamp,
  /** Set only by a restore: when the entry was first posted. */
  originalPostedAt: timestamp.nullable().default(null),
  createdBy: z.string().min(1),
  deviceId: z.string().min(1),
  movements: z.array(entryMovementSchema),
  receipt: receiptBodySchema.nullable().default(null),
  issue: issueBodySchema.nullable().default(null),
  /** Only a count has it (absent elsewhere, so rules that predate counts still take the rest). */
  count: countBodySchema.nullish(),
  /** A cancel: the id of the entry it reverses. */
  target: nullableString,
  /** A cancel: why. */
  reason: nullableString,
})
export type Entry = z.infer<typeof entrySchema>
/** An entry before the server stamps `postedAt`. */
export type NewEntry = Omit<Entry, 'postedAt' | 'originalPostedAt'>

/** A draft: editable and deletable until it is posted as an entry under the same id. */
export const draftSchema = z.discriminatedUnion('kind', [
  receiptSchema.extend({ kind: z.literal('receipt'), status: z.literal('draft') }),
  issueBatchSchema.extend({ kind: z.literal('issue'), status: z.literal('draft') }),
  // An open count keeps each device's lines apart, by item code: no device writes over another.
  countBodySchema.extend({
    kind: z.literal('count'),
    status: z.literal('draft'),
    lines: z.record(z.string(), z.record(z.string(), countLineSchema)),
  }),
])
export type DraftDoc = z.infer<typeof draftSchema>
