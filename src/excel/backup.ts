import ExcelJS from 'exceljs'
import { countedLines, scopeLabel } from '../domain/count'
import { toMillis } from '../domain/dates'
import type { CountRow, MovementRow, StoredDraft, StoredEntry } from '../domain/entry'
import type { InvoicePage } from '../domain/invoicePages'
import type { Kit } from '../domain/kits'
import type { Order, PastOrder } from '../domain/orders'
import type { Settlement } from '../domain/missing'
import type { ParityWeek } from '../domain/parityWeeks'
import type { SmallPhoto } from '../domain/photos'
import type { SignedPage } from '../domain/signedPapers'
import type { IssueBatch, Item, Receipt, Settings } from '../domain/types'
import { rowMark, type Manifest } from './backupCheck'
import { backupFileName, workbookBytes, type XlsxFile } from './bytes'
import { PAGE_SETUP, withArial } from './sheetSetup'

export type BackupCell = string | number | boolean | null
type Column<T> = {
  /** The schema field this column keeps (a column may flatten a nested field). */
  readonly field: string
  readonly header: string
  readonly width: number
  readonly value: (row: T) => BackupCell
}

export const ITEMS_SHEET = 'الأصناف'
export const MOVEMENTS_SHEET = 'الحركات'
export const DOCUMENTS_SHEET = 'المستندات'
/** The exact data a restore reads: one JSON value per row, split over rows when long. */
export const DATA_SHEET = 'بيانات الاستعادة'
export const DATA_FORMAT = 'warehouse-os-backup-v2'
/** Excel holds at most 32,767 characters in a cell. */
export const DATA_PART_CHARS = 30_000

/** A server timestamp as ISO text (UTC), or empty. */
function iso(ts: unknown): string {
  const ms = toMillis(ts)
  return ms > 0 ? new Date(ms).toISOString() : ''
}

const col = <T>(
  field: string,
  header: string,
  width: number,
  value: (row: T) => BackupCell,
): Column<T> => ({ field, header, width, value })

/** Every item field. Money is kept in piastres (exact) and again in pounds (readable). */
export const ITEM_COLUMNS: readonly Column<Item>[] = [
  col('code', 'الكود', 12, (i) => i.code),
  col('page', 'الصفحة', 8, (i) => i.page),
  col('category', 'الفئة', 16, (i) => i.category),
  col('nameAr', 'الصنف', 30, (i) => i.nameAr),
  col('nameEn', 'الاسم الإنجليزي', 26, (i) => i.nameEn),
  col('material', 'الخامة', 14, (i) => i.material),
  col('size', 'المقاس', 12, (i) => i.size),
  col('unit', 'الوحدة', 10, (i) => i.unit),
  col('supplier', 'الشركة الموردة', 20, (i) => i.supplier),
  col('gtins', 'الباركود (GTIN)', 24, (i) => i.gtins.join(', ')),
  col('authorityCode', 'كود الهيئة', 14, (i) => i.authorityCode),
  col('priceMinor', 'السعر بالقرش', 12, (i) => i.priceMinor),
  col('priceMinor', 'السعر (ج)', 12, (i) => i.priceMinor / 100),
  col('priceSetAt', 'وقت تعديل السعر يدويًا', 24, (i) => iso(i.priceSetAt)),
  col('reorderManual', 'حد الطلب اليدوي', 12, (i) => i.reorderManual),
  col('location', 'المكان', 16, (i) => i.location ?? ''),
  col('active', 'نشط', 8, (i) => i.active),
  col('updatedAt', 'آخر تعديل', 24, (i) => iso(i.updatedAt)),
]

/** Every movement field, with its id, source and reversal link. */
export const MOVEMENT_COLUMNS: readonly Column<MovementRow>[] = [
  col('id', 'المعرّف', 28, (m) => m.id),
  col('type', 'نوع الحركة', 10, (m) => m.type),
  col('itemCode', 'الكود', 12, (m) => m.itemCode),
  col('qty', 'الكمية', 8, (m) => m.qty),
  col('businessDate', 'التاريخ', 12, (m) => m.businessDate),
  col('postedAt', 'وقت الاعتماد', 24, (m) => iso(m.postedAt)),
  col('priceMinor', 'السعر بالقرش', 12, (m) => m.priceMinor),
  col('batchNo', 'التشغيلة', 14, (m) => m.batchNo),
  col('expiry', 'الصلاحية', 12, (m) => m.expiry),
  col('docNumber', 'رقم الإذن', 16, (m) => m.docNumber),
  col('reference', 'المرجع', 14, (m) => m.reference),
  col('note', 'ملاحظات', 24, (m) => m.note),
  col('supplier', 'الشركة', 18, (m) => m.supplier),
  col('source', 'مصدر الحركة', 10, (m) => m.source.kind),
  col('source', 'مستند المصدر', 28, (m) => m.source.id),
  col('source', 'صف الاستيراد', 10, (m) => m.source.row ?? null),
  col('substituteFor', 'بدل عن (كود)', 12, (m) => m.substituteFor?.itemCode ?? null),
  col('substituteFor', 'بدل عن (كمية)', 10, (m) => m.substituteFor?.qty ?? null),
  col('reverses', 'بتعكس الحركة', 28, (m) => m.reverses),
  col('reason', 'السبب', 24, (m) => m.reason),
  col('deviceId', 'الجهاز', 24, (m) => m.deviceId),
  col('createdBy', 'اتسجّلت بواسطة', 28, (m) => m.createdBy),
]

export type BackupReceipt = Receipt & { readonly id: string }
export type BackupBatch = IssueBatch & { readonly id: string }

/** One flattened row of "المستندات": a document with one of its lines. */
interface DocRow {
  readonly kind: 'استلام' | 'صرف' | 'جرد'
  readonly id: string
  readonly status: string
  readonly number: string
  readonly date: string
  readonly postedAt: string
  readonly cancelledAt: string
  readonly cancelReason: string | null
  readonly party: string
  readonly invoiceNo: string | null
  readonly invoiceDate: string | null
  readonly supplyRequestNo: string | null
  readonly supplyOrderNo: string | null
  readonly permits: string
  readonly requestedValueMinor: number | null
  readonly issuedValueMinor: number | null
  readonly lineKind: 'سطر استلام' | 'مطلوب' | 'مصروف' | 'معدود' | ''
  readonly n: number | null
  readonly itemCode: string | null
  readonly scannedGtin: string | null
  readonly authorityCode: string | null
  readonly batchNo: string | null
  readonly mfgDate: string | null
  readonly expiry: string | null
  readonly qtyA: number | null
  readonly qtyB: number | null
  readonly priceMinor: number | null
  readonly prevPriceMinor: number | null
  readonly diffReason: string | null
  readonly expiredReason: string | null
  readonly forItemCode: string | null
  readonly negativeReason: string | null
}

const STATUS: Readonly<Record<string, string>> = {
  draft: 'مسودة',
  posted: 'معتمد',
  cancelled: 'ملغي',
}

const BLANK_LINE = {
  lineKind: '',
  n: null,
  itemCode: null,
  scannedGtin: null,
  authorityCode: null,
  batchNo: null,
  mfgDate: null,
  expiry: null,
  qtyA: null,
  qtyB: null,
  priceMinor: null,
  prevPriceMinor: null,
  diffReason: null,
  expiredReason: null,
  forItemCode: null,
  negativeReason: null,
} as const satisfies Partial<DocRow>

function receiptHead(r: BackupReceipt) {
  return {
    kind: 'استلام' as const,
    id: r.id,
    status: STATUS[r.status] ?? r.status,
    number: r.deliveryNo,
    date: r.businessDate,
    postedAt: iso(r.postedAt),
    cancelledAt: iso(r.cancelledAt),
    cancelReason: r.cancelReason,
    party: r.supplier,
    invoiceNo: r.invoiceNo,
    invoiceDate: r.invoiceDate,
    supplyRequestNo: r.supplyRequestNo,
    supplyOrderNo: r.supplyOrderNo,
    permits: '',
    requestedValueMinor: null,
    issuedValueMinor: null,
  }
}

function batchHead(b: BackupBatch) {
  return {
    kind: 'صرف' as const,
    id: b.id,
    status: STATUS[b.status] ?? b.status,
    number: String(b.number),
    date: b.businessDate,
    postedAt: iso(b.postedAt),
    cancelledAt: iso(b.cancelledAt),
    cancelReason: b.cancelReason,
    party: b.rep,
    invoiceNo: null,
    invoiceDate: null,
    supplyRequestNo: null,
    supplyOrderNo: null,
    permits: b.permits.join(', '),
    requestedValueMinor: b.requestedValueMinor,
    issuedValueMinor: b.issuedValueMinor,
  }
}

function receiptRows(r: BackupReceipt): DocRow[] {
  const head = receiptHead(r)
  if (r.lines.length === 0) return [{ ...head, ...BLANK_LINE }]
  return r.lines.map((l) => ({
    ...head,
    ...BLANK_LINE,
    lineKind: 'سطر استلام',
    n: l.n,
    itemCode: l.itemCode,
    scannedGtin: l.scannedGtin,
    authorityCode: l.authorityCode,
    batchNo: l.batchNo,
    mfgDate: l.mfgDate,
    expiry: l.expiry,
    qtyA: l.invoicedQty,
    qtyB: l.countedQty,
    priceMinor: l.priceMinor,
    prevPriceMinor: l.prevPriceMinor,
    diffReason: l.diffReason,
    expiredReason: l.expiredReason,
  }))
}

function batchRows(b: BackupBatch): DocRow[] {
  const head = batchHead(b)
  const requested: DocRow[] = b.requested.map((r) => ({
    ...head,
    ...BLANK_LINE,
    lineKind: 'مطلوب',
    itemCode: r.itemCode,
    qtyA: r.qty,
    priceMinor: r.priceMinor,
  }))
  const issued: DocRow[] = b.issued.map((l) => ({
    ...head,
    ...BLANK_LINE,
    lineKind: 'مصروف',
    n: l.n,
    itemCode: l.itemCode,
    batchNo: l.batchNo,
    expiry: l.expiry,
    qtyB: l.qty,
    forItemCode: l.forItemCode,
    negativeReason: l.negativeReason,
  }))
  const rows = [...requested, ...issued]
  return rows.length === 0 ? [{ ...head, ...BLANK_LINE }] : rows
}

/** A count, a row per item: the book in the first quantity, the hand's count in the second. */
function countRows(c: CountRow): DocRow[] {
  const head = {
    kind: 'جرد' as const,
    id: c.id,
    status: STATUS[c.status] ?? c.status,
    number: '',
    date: c.businessDate,
    postedAt: iso(c.postedAt),
    cancelledAt: iso(c.cancelledAt),
    cancelReason: c.cancelReason,
    party: scopeLabel(c.scope),
    invoiceNo: null,
    invoiceDate: null,
    supplyRequestNo: null,
    supplyOrderNo: null,
    permits: '',
    requestedValueMinor: null,
    issuedValueMinor: null,
  }
  const lines = countedLines(c.lines)
  if (lines.length === 0) return [{ ...head, ...BLANK_LINE }]
  return lines.map((l) => ({
    ...head,
    ...BLANK_LINE,
    lineKind: 'معدود',
    itemCode: l.itemCode,
    qtyA: l.bookQty,
    qtyB: l.countedQty,
    priceMinor: l.priceMinor,
    diffReason: l.reason,
  }))
}

const dcol = (header: string, width: number, value: (r: DocRow) => BackupCell) =>
  col<DocRow>(header, header, width, value)

/** Receipts and issue batches with their lines, flattened to one row per line. */
export const DOCUMENT_COLUMNS: readonly Column<DocRow>[] = [
  dcol('نوع المستند', 12, (r) => r.kind),
  dcol('معرّف المستند', 28, (r) => r.id),
  dcol('الحالة', 10, (r) => r.status),
  dcol('رقم الإذن / الدفعة', 16, (r) => r.number),
  dcol('التاريخ', 12, (r) => r.date),
  dcol('وقت الاعتماد', 24, (r) => r.postedAt),
  dcol('وقت الإلغاء', 24, (r) => r.cancelledAt),
  dcol('سبب الإلغاء', 24, (r) => r.cancelReason),
  dcol('الشركة / المندوب', 20, (r) => r.party),
  dcol('رقم الفاتورة', 14, (r) => r.invoiceNo),
  dcol('تاريخ الفاتورة', 12, (r) => r.invoiceDate),
  dcol('رقم طلب التوريد', 14, (r) => r.supplyRequestNo),
  dcol('رقم أمر التوريد', 14, (r) => r.supplyOrderNo),
  dcol('أرقام الأذون', 20, (r) => r.permits),
  dcol('قيمة المطلوب بالقرش', 14, (r) => r.requestedValueMinor),
  dcol('قيمة المصروف بالقرش', 14, (r) => r.issuedValueMinor),
  dcol('نوع السطر', 12, (r) => r.lineKind),
  dcol('رقم السطر', 8, (r) => r.n),
  dcol('كود الصنف', 12, (r) => r.itemCode),
  dcol('الباركود المتمسح', 16, (r) => r.scannedGtin),
  dcol('كود الهيئة', 12, (r) => r.authorityCode),
  dcol('التشغيلة', 14, (r) => r.batchNo),
  dcol('تاريخ الإنتاج', 12, (r) => r.mfgDate),
  dcol('الصلاحية', 12, (r) => r.expiry),
  dcol('الكمية بالفاتورة / المطلوبة / الدفترية', 14, (r) => r.qtyA),
  dcol('الكمية المعدودة / المصروفة', 14, (r) => r.qtyB),
  dcol('السعر بالقرش', 12, (r) => r.priceMinor),
  dcol('السعر السابق بالقرش', 14, (r) => r.prevPriceMinor),
  dcol('سبب الفرق', 20, (r) => r.diffReason),
  dcol('سبب الصلاحية المنتهية', 20, (r) => r.expiredReason),
  dcol('بدل عن', 12, (r) => r.forItemCode),
  dcol('سبب الصرف بالسالب', 20, (r) => r.negativeReason),
]

export interface BackupData {
  /** Items as shown (the price in use), for the readable sheets. */
  readonly items: readonly Item[]
  readonly movements: readonly MovementRow[]
  readonly receipts: readonly BackupReceipt[]
  readonly issueBatches: readonly BackupBatch[]
  readonly counts: readonly CountRow[]
  /** What the database holds, exactly: the restore puts this back. */
  readonly stored: {
    readonly items: readonly Item[]
    readonly entries: readonly StoredEntry[]
    readonly drafts: readonly StoredDraft[]
    readonly settings: Settings
    /** The items' small photos. The large ones stay in the database only. */
    readonly photos?: readonly SmallPhoto[]
    /** What is on the way. */
    readonly orders?: readonly Order[]
    /** The orders that are over. */
    readonly pastOrders?: readonly PastOrder[]
    /** The kits of items that go out together. */
    readonly kits?: readonly Kit[]
    /** What closed pieces missing from deliveries. */
    readonly settlements?: readonly Settlement[]
    /** Which receipts have photos of their invoice. The photos are files beside this one. */
    readonly invoicePages?: readonly InvoicePage[]
    /** Which permits have photos of their signed paper. As above. */
    readonly signedPages?: readonly SignedPage[]
    /** The weekly comparisons with the workbook. */
    readonly parityWeeks?: readonly ParityWeek[]
  }
}

type DataRow = readonly [type: string, id: string, part: number, json: string]

/**
 * What an .xlsx cell does not give back as it was: half of a pair where a text is cut, a control
 * character, and `_x`, which starts an escape there. Written the JSON way they all survive.
 */
const FRAGILE = /[\u007f-\u009f\ud800-\udfff\ufffe\uffff]|_(?=x)/g
const cellSafe = (json: string): string =>
  json.replace(FRAGILE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

/** One stored document as JSON rows; timestamps become milliseconds. */
function dataRows(type: string, id: string, value: unknown): DataRow[] {
  const json = cellSafe(JSON.stringify(value))
  const rows: DataRow[] = []
  for (let i = 0, part = 1; i < json.length || part === 1; i += DATA_PART_CHARS, part += 1) {
    rows.push([type, id, part, json.slice(i, i + DATA_PART_CHARS)])
  }
  return rows
}

/**
 * The settings a restored database cannot work without: what was imported and which ledger rows
 * were already pasted into the workbook (or they would be offered, and counted, twice). The last
 * backup time stays out: a restored database has no backup of its own yet.
 */
function settingsJson(s: Settings, ms: (ts: unknown) => number | null) {
  const imported = s.workbookImport
  return {
    coverageMonths: s.coverageMonths,
    defaultReorder: s.defaultReorder,
    lastLedgerExportedIds: s.lastLedgerExportedIds,
    lastLedgerExportAtMs: ms(s.lastLedgerExportAt),
    workbookImport: imported && {
      importedAtMs: ms(imported.importedAt) ?? 0,
      movementCount: imported.movementCount,
      fileName: imported.fileName,
    },
  }
}

/** First of all rows: when the file was made and how many documents of each kind follow. */
function manifestRow(rows: readonly DataRow[], madeAtMs: number): DataRow {
  const counts: Record<string, number> = {}
  for (const [type, , part] of rows) if (part === 1) counts[type] = (counts[type] ?? 0) + 1
  const manifest: Manifest = { madeAtMs, counts }
  return ['format', DATA_FORMAT, 1, JSON.stringify(manifest)]
}

function storedRows(stored: BackupData['stored']): DataRow[] {
  const ms = (ts: unknown): number | null => {
    const v = toMillis(ts)
    return v > 0 ? v : null
  }
  return [
    ...stored.items.flatMap(({ updatedAt: _u, priceSetAt, ...item }) =>
      dataRows('item', item.code, { ...item, priceSetAtMs: ms(priceSetAt) }),
    ),
    ...stored.entries.flatMap(({ id, postedAt, originalPostedAt, ...entry }) =>
      dataRows('entry', id, {
        ...entry,
        id,
        postedAtMs: ms(postedAt) ?? 0,
        originalPostedAtMs: ms(originalPostedAt),
      }),
    ),
    ...stored.drafts.flatMap((draft) => dataRows('draft', draft.id, draft)),
    ...(stored.photos ?? []).flatMap((p) => dataRows('photo', p.itemCode, p)),
    ...(stored.orders ?? []).flatMap((o) => dataRows('order', o.itemCode, o)),
    ...(stored.pastOrders ?? []).flatMap((o) => dataRows('pastOrder', o.id, o)),
    ...(stored.kits ?? []).flatMap((k) => dataRows('kit', k.id, k)),
    ...(stored.settlements ?? []).flatMap((s) => dataRows('settlement', s.id, s)),
    ...(stored.invoicePages ?? []).flatMap((p) => dataRows('invoicePage', p.id, p)),
    ...(stored.signedPages ?? []).flatMap((p) => dataRows('signedPage', p.id, p)),
    ...(stored.parityWeeks ?? []).flatMap((w) => dataRows('parityWeek', w.id, w)),
    ...dataRows('settings', 'app', settingsJson(stored.settings, ms)),
  ]
}

function addDataSheet(
  workbook: ExcelJS.Workbook,
  stored: BackupData['stored'],
  madeAtMs: number,
): void {
  const sheet = workbook.addWorksheet(DATA_SHEET, { views: [{ rightToLeft: true }] })
  sheet.columns = [
    { header: 'النوع', width: 10 },
    { header: 'المعرّف', width: 30 },
    { header: 'الجزء', width: 8 },
    { header: 'البيانات', width: 80 },
    { header: 'علامة التأكد', width: 12 },
  ]
  const rows = storedRows(stored)
  for (const row of [manifestRow(rows, madeAtMs), ...rows]) sheet.addRow([...row, rowMark(...row)])
}

function addSheet<T>(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: readonly Column<T>[],
  rows: readonly T[],
): void {
  const sheet = workbook.addWorksheet(name, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
    pageSetup: PAGE_SETUP,
  })
  sheet.columns = columns.map((c) => ({ header: c.header, width: c.width }))
  for (const row of rows) sheet.addRow(columns.map((c) => c.value(row)))
  sheet.eachRow((row) => row.eachCell(withArial))
  sheet.getRow(1).eachCell((cell) => {
    cell.font = { ...cell.font, bold: true }
  })
}

/**
 * FR-062: three readable sheets (every field, plain values, no formulas), and the exact data a
 * restore reads (every item, entry and draft, with their times, and the settings).
 */
export function buildBackupWorkbook(data: BackupData, madeAtMs = Date.now()): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook()
  const documents = [
    ...data.receipts.flatMap(receiptRows),
    ...data.issueBatches.flatMap(batchRows),
    ...data.counts.flatMap(countRows),
  ]
  addSheet(workbook, ITEMS_SHEET, ITEM_COLUMNS, data.items)
  addSheet(workbook, MOVEMENTS_SHEET, MOVEMENT_COLUMNS, data.movements)
  addSheet(workbook, DOCUMENTS_SHEET, DOCUMENT_COLUMNS, documents)
  addDataSheet(workbook, data.stored, madeAtMs)
  return workbook
}

export async function backupFile(data: BackupData, day: string): Promise<XlsxFile> {
  return { fileName: backupFileName(day), bytes: await workbookBytes(buildBackupWorkbook(data)) }
}
