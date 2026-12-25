import ExcelJS from 'exceljs'
import type { MovementDoc } from '../data/deriveLedger'
import { formatDay } from '../domain/fieldInput'
import { postedTotals } from '../domain/issue'
import { itemLabel } from '../domain/itemLabel'
import { fromMinor } from '../domain/money'
import type { IssueBatch, Item } from '../domain/types'
import { workbookBytes, type XlsxFile } from './bytes'
import { ISSUE_COLUMNS, ISSUE_SIGNATURES, issuePrices, PrintError, statusLine } from './paper'
import {
  addHeaderBlock,
  addSignatureBlocks,
  addTableHeader,
  addVoucherCode,
  BOX,
  FIRST_LINE_ROW,
  INFO_ROW,
  MONEY_FORMAT,
  newPrintSheet,
  put,
  putCell,
  putSpan,
} from './printLayout'

const WIDTHS = [5, 5, 11, 40, 9, 11, 12, 30]
const NUMBER = '0'
const PERMITS_PER_LINE = 70

export type PrintableBatch = IssueBatch & { readonly id: string }
type ItemInfo = Pick<Item, 'code' | 'nameAr' | 'size' | 'page'>

export interface IssuePrintInput {
  readonly batch: PrintableBatch
  /** Only names, sizes and pages are read. */
  readonly items: readonly ItemInfo[]
  /** The movements, for the unit price each line was issued at (stored when it was posted). */
  readonly movements: readonly MovementDoc[]
}

function pricesOf(input: IssuePrintInput): ReadonlyMap<number, number> {
  const prices = issuePrices(input.batch, input.movements)
  if (prices === null) {
    throw new PrintError('حركات الدفعة لسه ما اتحمّلتش، فالأسعار مش معروفة. استنى لحظة وجرّب تاني.')
  }
  return prices
}

function addInfoRows(sheet: ExcelJS.Worksheet, batch: PrintableBatch): void {
  const last = ISSUE_COLUMNS.length
  putSpan(sheet, INFO_ROW, 1, 4, `المندوب: ${batch.rep}`, { bold: true, wrap: true })
  putSpan(sheet, INFO_ROW, 5, 6, `التاريخ: ${formatDay(batch.businessDate)}`, { wrap: true })
  putSpan(sheet, INFO_ROW, 7, last, `الحالة: ${statusLine(batch)}`, { wrap: true })
  const permits = batch.permits.join(', ')
  putSpan(sheet, INFO_ROW + 1, 1, last, `أرقام الأذون: ${permits}`, { wrap: true })
  const wrapped = Math.max(1, Math.ceil(permits.length / PERMITS_PER_LINE))
  sheet.getRow(INFO_ROW + 1).height = 18 * wrapped
}

function addLines(
  sheet: ExcelJS.Worksheet,
  input: IssuePrintInput,
  prices: ReadonlyMap<number, number>,
): number {
  const byCode = new Map(input.items.map((i) => [i.code, i]))
  let row = FIRST_LINE_ROW
  for (const line of input.batch.issued) {
    const item = byCode.get(line.itemCode)
    const price = prices.get(line.n) ?? 0
    const requested = line.forItemCode === null ? undefined : byCode.get(line.forItemCode)
    putCell(sheet, row, 1, line.n, { format: NUMBER })
    putCell(sheet, row, 2, item?.page ?? null, { format: NUMBER })
    putCell(sheet, row, 3, line.itemCode)
    putCell(sheet, row, 4, item ? itemLabel(item) : '', { align: 'right', wrap: true })
    putCell(sheet, row, 5, line.qty, { format: NUMBER })
    putCell(sheet, row, 6, fromMinor(price), { format: MONEY_FORMAT })
    putCell(sheet, row, 7, fromMinor(line.qty * price), { format: MONEY_FORMAT })
    putCell(sheet, row, 8, requested ? itemLabel(requested) : (line.forItemCode ?? ''), {
      align: 'right',
      wrap: true,
    })
    row += 1
  }
  return row
}

/** The pieces handed over, then the stored totals: requested value, issued value, difference. */
function addTotals(sheet: ExcelJS.Worksheet, batch: PrintableBatch, startRow: number): number {
  const totals = postedTotals(batch)
  const rows: readonly (readonly [string, number])[] = [
    ['قيمة المطلوب', totals.requestedMinor],
    ['قيمة المصروف', totals.issuedMinor],
    ['الفرق', totals.differenceMinor],
  ]
  const pieces = batch.issued.reduce((n, l) => n + l.qty, 0)
  putSpan(sheet, startRow, 1, 4, 'عدد القطع', { bold: true, box: true })
  putCell(sheet, startRow, 5, pieces, { format: NUMBER })
  rows.forEach(([label, minor], i) => {
    const row = startRow + 1 + i
    putSpan(sheet, row, 1, 4, label, { bold: true, box: true })
    sheet.mergeCells(row, 5, row, 6)
    put(sheet, row, 5, fromMinor(minor), { bold: true, align: 'center' }).numFmt = MONEY_FORMAT
    sheet.getCell(row, 5).border = BOX
    sheet.getCell(row, 6).border = BOX
  })
  return startRow + 1 + rows.length
}

/** إذن صرف (contracts/excel-exports.md §2). Throws `PrintError` if a line's movement is missing. */
export function buildIssuePrint(input: IssuePrintInput): ExcelJS.Workbook {
  const { batch } = input
  const prices = pricesOf(input)
  const workbook = new ExcelJS.Workbook()
  const sheet = newPrintSheet(workbook, 'إذن صرف', WIDTHS)
  const columns = ISSUE_COLUMNS.length
  addHeaderBlock(sheet, columns, `إذن صرف — دفعة ${batch.number}`, batch.status === 'cancelled')
  addVoucherCode(sheet, batch.id, 7, columns)
  addInfoRows(sheet, batch)
  addTableHeader(sheet, ISSUE_COLUMNS)
  const after = addLines(sheet, input, prices)
  const totalsEnd = addTotals(sheet, batch, after + 1)
  addSignatureBlocks(sheet, totalsEnd + 1, columns, ISSUE_SIGNATURES)
  return workbook
}

export function issuePrintFileName(batch: Pick<IssueBatch, 'number'>): string {
  return `صرف-دفعة-${batch.number}.xlsx`
}

export async function issuePrintFile(input: IssuePrintInput): Promise<XlsxFile> {
  return {
    fileName: issuePrintFileName(input.batch),
    bytes: await workbookBytes(buildIssuePrint(input)),
  }
}
