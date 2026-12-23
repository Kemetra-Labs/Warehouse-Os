import { describe, expect, it } from 'vitest'
import { monthlyReport, moved, type ReorderRow } from '../../../src/domain/reports'
import { buildMonthlyPrint, buildReorderPrint } from '../../../src/excel/printReports'
import { item, mov } from '../../helpers/exportFixtures'

const ITEMS = [item('SCR-01', { priceMinor: 250 }), item('SCR-02', { page: 13, priceMinor: 100 })]
const report = monthlyReport({
  items: ITEMS,
  movements: [
    mov({ qty: 10, businessDate: '2026-10-01' }),
    mov({ type: 'صرف', qty: 3, businessDate: '2026-11-05' }),
  ],
  month: '2026-11',
  today: '2026-12-22',
})

describe('the monthly statement file', () => {
  it('lies down on A4, with the heading, a row per item and the totals', () => {
    const sheet = buildMonthlyPrint({ report, rows: report.rows }).worksheets[0]
    if (!sheet) throw new Error('no sheet')
    expect(sheet.pageSetup.orientation).toBe('landscape')
    expect(sheet.getCell('A4').value).toBe('كشف الحركة عن شهر 11/2026')
    const cells = (row: number) =>
      Array.from({ length: 14 }, (_, i) => sheet.getRow(row).getCell(i + 1).value)
    expect(cells(9)).toContain('رصيد أول المدة')
    expect(cells(10).slice(5)).toEqual([10, 0, 3, 0, 0, 0, 7, 2.5, 17.5])
    expect(cells(12)[0]).toBe('الإجمالي')
    expect(cells(12).slice(5)).toEqual([10, 0, 3, 0, 0, 0, 7, '', 17.5])
  })

  it('says so when it lists only what moved', () => {
    const sheet = buildMonthlyPrint({ report, rows: report.rows.filter(moved) }).worksheets[0]
    expect(String(sheet?.getCell('A7').value)).toContain('اللي اتحركت')
  })
})

describe('the reorder list file', () => {
  it('has a row per item and adds up the pieces and the value', () => {
    const row = (code: string, suggested: number): ReorderRow => ({
      item: item(code, { priceMinor: 100 }),
      balance: 0,
      reorder: 5,
      status: 'نافد',
      monthly: 1.5,
      onTheWay: 2,
      suggested,
      valueMinor: suggested * 100,
    })
    const rows = [row('SCR-01', 4), row('SCR-02', 6)]
    const sheet = buildReorderPrint({ rows, cover: '3 شهور' }).worksheets[0]
    expect(sheet?.getRow(10).getCell(9).value).toBe(1.5)
    expect(sheet?.getRow(10).getCell(10).value).toBe(2)
    expect(sheet?.getRow(12).getCell(11).value).toBe(10)
    expect(sheet?.getRow(12).getCell(13).value).toBe(10)
  })
})
