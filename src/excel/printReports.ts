import ExcelJS from 'exceljs'
import { cairoToday } from '../domain/dates'
import { formatDay } from '../domain/fieldInput'
import { formatMoney, fromMinor } from '../domain/money'
import type { OnTheWay } from '../domain/orders'
import type { BudgetPlan, PlannedRow } from '../domain/budget'
import { moved, type MonthlyReport, type MonthlyRow, type ReorderRow } from '../domain/reports'
import type { Item } from '../domain/types'
import { workbookBytes, type XlsxFile } from './bytes'
import { itemLabel } from '../domain/itemLabel'
import {
  addHeaderBlock,
  addSignatureBlocks,
  addTableHeader,
  FIRST_LINE_ROW,
  INFO_ROW,
  MONEY_FORMAT,
  newPrintSheet,
  putCell,
  putSpan,
} from './printLayout'

const NUMBER = '0;-0;0'

interface Column<T> {
  readonly header: string
  readonly width: number
  readonly value: (row: T, index: number) => string | number
  readonly format?: string
  readonly text?: boolean
}

function addRows<T>(
  sheet: ExcelJS.Worksheet,
  columns: readonly Column<T>[],
  rows: readonly T[],
): number {
  rows.forEach((row, i) =>
    columns.forEach((c, col) => {
      const style = c.text ? { align: 'right' as const, wrap: true } : {}
      const value = c.value(row, i)
      const format = typeof value === 'number' ? (c.format ?? NUMBER) : undefined
      putCell(sheet, FIRST_LINE_ROW + i, col + 1, value, format ? { ...style, format } : style)
    }),
  )
  return FIRST_LINE_ROW + rows.length
}

/** Totals under their columns; the label takes the columns before the first one. */
function addTotalRow(
  sheet: ExcelJS.Worksheet,
  row: number,
  columns: number,
  totals: ReadonlyMap<number, { readonly value: number; readonly format?: string }>,
): void {
  const first = Math.min(...totals.keys())
  putSpan(sheet, row, 1, first - 1, 'الإجمالي', { bold: true, box: true, align: 'center' })
  for (let col = first; col <= columns; col += 1) {
    const total = totals.get(col)
    putCell(sheet, row, col, total?.value ?? '', { bold: true, format: total?.format ?? NUMBER })
  }
}

export interface MonthlyPrintInput {
  readonly report: MonthlyReport
  /** The rows on screen: all of them, or only those that moved. */
  readonly rows: readonly MonthlyRow[]
}

const MONTHLY: readonly Column<MonthlyRow>[] = [
  { header: 'م', width: 5, value: (_r, i) => i + 1 },
  { header: 'ص', width: 5, value: (r) => r.item.page },
  { header: 'الكود', width: 10, value: (r) => r.item.code },
  { header: 'الصنف', width: 38, value: (r) => itemLabel(r.item), text: true },
  { header: 'الوحدة', width: 8, value: (r) => r.item.unit },
  { header: 'رصيد أول المدة', width: 9, value: (r) => r.opening },
  { header: 'الوارد', width: 8, value: (r) => r.received },
  { header: 'المنصرف', width: 8, value: (r) => r.issued },
  { header: 'المرتجع', width: 8, value: (r) => r.returned },
  { header: 'التسويات', width: 9, value: (r) => r.adjusted },
  { header: 'إلغاء مستندات سابقة', width: 11, value: (r) => r.cancelledEarlier },
  { header: 'رصيد آخر المدة', width: 9, value: (r) => r.closing },
  { header: 'السعر', width: 11, value: (r) => fromMinor(r.priceMinor), format: MONEY_FORMAT },
  { header: 'القيمة', width: 14, value: (r) => fromMinor(r.valueMinor), format: MONEY_FORMAT },
]

/** كشف الحركة الشهري, on A4 landscape. */
export function buildMonthlyPrint({ report, rows }: MonthlyPrintInput): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook()
  const sheet = newPrintSheet(
    workbook,
    'كشف الحركة',
    MONTHLY.map((c) => c.width),
  )
  sheet.pageSetup.orientation = 'landscape'
  const [year, month] = report.month.split('-')
  addHeaderBlock(sheet, MONTHLY.length, `كشف الحركة عن شهر ${month}/${year}`, false)
  const filtered = rows.length < report.rows.length && rows.every(moved)
  putSpan(sheet, INFO_ROW, 1, 7, `حتى ${formatDay(report.until)}`, { bold: true })
  putSpan(sheet, INFO_ROW, 8, MONTHLY.length, `تاريخ الطباعة: ${formatDay(cairoToday())}`)
  if (filtered)
    putSpan(
      sheet,
      INFO_ROW + 1,
      1,
      MONTHLY.length,
      'الأصناف اللي اتحركت في الشهر بس. الإجمالي لكل الأصناف.',
    )
  addTableHeader(
    sheet,
    MONTHLY.map((c) => c.header),
  )
  const end = addRows(sheet, MONTHLY, rows)
  const t = report.totals
  addTotalRow(
    sheet,
    end,
    MONTHLY.length,
    new Map([
      [6, { value: t.opening }],
      [7, { value: t.received }],
      [8, { value: t.issued }],
      [9, { value: t.returned }],
      [10, { value: t.adjusted }],
      [11, { value: t.cancelledEarlier }],
      [12, { value: t.closing }],
      [14, { value: fromMinor(t.valueMinor), format: MONEY_FORMAT }],
    ]),
  )
  addSignatureBlocks(sheet, end + 2, MONTHLY.length, ['أمين المخزن', 'المراجع', 'مدير المستشفى'])
  return workbook
}

export async function monthlyFile(input: MonthlyPrintInput): Promise<XlsxFile> {
  return {
    fileName: `كشف-الحركة-${input.report.month}.xlsx`,
    bytes: await workbookBytes(buildMonthlyPrint(input)),
  }
}

export interface ComingRow extends OnTheWay {
  readonly item: Item
}

export interface ReorderPrintInput {
  readonly rows: readonly ReorderRow[]
  /** Ordered and not here yet: why an item out of stock may be missing from the list. */
  readonly coming: readonly ComingRow[]
  /** How long the quantities last, in words; empty when a budget cut them. */
  readonly cover: string
  /** The budget the rows were picked by. Left out of a file that can go to a company. */
  readonly plan?: BudgetPlan
}

const SUGGESTED = 'الكمية المقترحة'
const VALUE = 'القيمة'

const REORDER: readonly Column<ReorderRow>[] = [
  { header: 'م', width: 5, value: (_r, i) => i + 1 },
  { header: 'ص', width: 5, value: (r) => r.item.page },
  { header: 'الكود', width: 10, value: (r) => r.item.code },
  { header: 'الصنف', width: 38, value: (r) => r.item.nameAr, text: true },
  { header: 'المقاس', width: 12, value: (r) => r.item.size },
  { header: 'الشركة', width: 16, value: (r) => r.item.supplier, text: true },
  { header: 'الرصيد', width: 8, value: (r) => r.balance },
  { header: 'حد الطلب', width: 8, value: (r) => r.reorder },
  { header: 'المطلوب في الشهر', width: 10, value: (r) => r.monthly, format: '0.0' },
  { header: 'في الطريق', width: 8, value: (r) => r.onTheWay },
  { header: SUGGESTED, width: 10, value: (r) => r.suggested },
  { header: 'السعر', width: 11, value: (r) => fromMinor(r.item.priceMinor), format: MONEY_FORMAT },
  { header: VALUE, width: 14, value: (r) => fromMinor(r.valueMinor), format: MONEY_FORMAT },
]

const COMING: readonly Column<ComingRow>[] = [
  { header: 'م', width: 5, value: (_r, i) => i + 1 },
  { header: 'ص', width: 5, value: (r) => r.item.page },
  { header: 'الكود', width: 10, value: (r) => r.item.code },
  { header: 'الصنف', width: 38, value: (r) => r.item.nameAr, text: true },
  { header: 'المقاس', width: 12, value: (r) => r.item.size },
  { header: 'الشركة', width: 16, value: (r) => r.item.supplier, text: true },
  { header: 'اتطلب يوم', width: 12, value: (r) => formatDay(r.orderedOn) },
  { header: 'المطلوب', width: 10, value: (r) => r.ordered },
  { header: 'وصل', width: 10, value: (r) => r.arrived },
  { header: 'لسه جاي', width: 10, value: (r) => r.left },
]

const NEEDED: Column<ReorderRow & { readonly needed?: number }> = {
  header: 'المحتاج',
  width: 9,
  value: (r) => r.needed ?? r.suggested,
}

/** With a budget: what is needed, beside what the money buys of it. */
const PLANNED: readonly Column<ReorderRow & { readonly needed?: number }>[] = REORDER.flatMap(
  (c) => (c.header === SUGGESTED ? [NEEDED, { ...c, header: 'نشتري' }] : [c]),
)

const LEFT: readonly Column<PlannedRow>[] = [
  ...REORDER.filter((c) => c.header !== SUGGESTED && c.header !== VALUE),
  { header: 'المحتاج', width: 10, value: (r) => r.needed },
  {
    header: 'قيمته',
    width: 14,
    value: (r) => (r.item.priceMinor > 0 ? fromMinor(r.needed * r.item.priceMinor) : 'من غير سعر'),
    format: MONEY_FORMAT,
  },
]

function addLeftSheet(workbook: ExcelJS.Workbook, plan: BudgetPlan): void {
  const sheet = newPrintSheet(
    workbook,
    'بره الميزانية',
    LEFT.map((c) => c.width),
  )
  sheet.pageSetup.orientation = 'landscape'
  addHeaderBlock(sheet, LEFT.length, 'أصناف محتاجينها والميزانية ما وصلتلهاش', false)
  putSpan(sheet, INFO_ROW, 1, LEFT.length, `التاريخ: ${formatDay(cairoToday())}`)
  addTableHeader(
    sheet,
    LEFT.map((c) => c.header),
  )
  addRows(sheet, LEFT, [...plan.left, ...plan.unpriced])
}

function addComingSheet(workbook: ExcelJS.Workbook, coming: readonly ComingRow[]): void {
  const sheet = newPrintSheet(
    workbook,
    'في الطريق',
    COMING.map((c) => c.width),
  )
  sheet.pageSetup.orientation = 'landscape'
  addHeaderBlock(sheet, COMING.length, 'أصناف اتطلبت ولسه في الطريق', false)
  putSpan(sheet, INFO_ROW, 1, COMING.length, `التاريخ: ${formatDay(cairoToday())}`)
  addTableHeader(
    sheet,
    COMING.map((c) => c.header),
  )
  addRows(sheet, COMING, coming)
}

/** كشف الطلبات, on A4 landscape, and what is on the way on a sheet of its own. */
export function buildReorderPrint(input: ReorderPrintInput): ExcelJS.Workbook {
  const { rows, coming, cover, plan } = input
  const columns = plan ? PLANNED : REORDER
  const workbook = new ExcelJS.Workbook()
  const sheet = newPrintSheet(
    workbook,
    'كشف الطلبات',
    columns.map((c) => c.width),
  )
  sheet.pageSetup.orientation = 'landscape'
  addHeaderBlock(sheet, columns.length, 'كشف الأصناف المطلوبة', false)
  putSpan(
    sheet,
    INFO_ROW,
    1,
    6,
    plan
      ? `المحتاج محسوب على: ${cover} · الميزانية: ${formatMoney(plan.budgetMinor)} ج`
      : cover === ''
        ? ''
        : `الكمية تكفي: ${cover}`,
    { bold: true },
  )
  putSpan(sheet, INFO_ROW, 7, columns.length, `التاريخ: ${formatDay(cairoToday())}`)
  addTableHeader(
    sheet,
    columns.map((c) => c.header),
  )
  const end = addRows(sheet, columns, rows)
  const value = rows.reduce((n, r) => n + r.valueMinor, 0)
  addTotalRow(
    sheet,
    end,
    columns.length,
    new Map([
      [columns.length - 2, { value: rows.reduce((n, r) => n + r.suggested, 0) }],
      [columns.length, { value: fromMinor(value), format: MONEY_FORMAT }],
    ]),
  )
  addSignatureBlocks(sheet, end + 2, columns.length, ['أمين المخزن', 'المراجع'])
  if (plan && plan.left.length + plan.unpriced.length > 0) addLeftSheet(workbook, plan)
  if (coming.length > 0) addComingSheet(workbook, coming)
  return workbook
}

export async function reorderFile(input: ReorderPrintInput): Promise<XlsxFile> {
  return {
    fileName: `كشف-الطلبات-${cairoToday()}.xlsx`,
    bytes: await workbookBytes(buildReorderPrint(input)),
  }
}
