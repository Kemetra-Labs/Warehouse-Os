import { describe, expect, it } from 'vitest'
import { monthlyReport, moved, type ReorderRow } from '../../../src/domain/reports'
import { planBudget } from '../../../src/domain/budget'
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
      perMonth: 1.5,
      onTheWay: 2,
      suggested,
      valueMinor: suggested * 100,
    })
    const rows = [row('SCR-01', 4), row('SCR-02', 6)]
    const sheet = buildReorderPrint({ rows, coming: [], cover: '3 شهور' }).worksheets[0]
    expect(sheet?.getRow(10).getCell(9).value).toBe(1.5)
    expect(sheet?.getRow(10).getCell(10).value).toBe(2)
    expect(sheet?.getRow(12).getCell(11).value).toBe(10)
    expect(sheet?.getRow(12).getCell(13).value).toBe(10)
  })

  it('sets what the money buys beside what is needed, and lists what it does not reach', () => {
    const row = (code: string, priceMinor: number): ReorderRow => ({
      item: item(code, { priceMinor }),
      balance: 0,
      reorder: 5,
      status: 'نافد',
      monthly: 1,
      perMonth: 1,
      onTheWay: 0,
      suggested: 4,
      valueMinor: 4 * priceMinor,
    })
    const plan = planBudget([row('SCR-01', 100), row('NAL-01', 9000), row('SCR-02', 0)], 300)
    const book = buildReorderPrint({ rows: plan.buy, coming: [], cover: 'شهر', plan })
    const [sheet, left] = book.worksheets
    expect(String(sheet?.getCell('A6').value)).toContain(
      'المحتاج محسوب على: شهر · الميزانية: 3.00 ج',
    )
    const cells = (row: number) => [11, 12, 13, 14].map((c) => sheet?.getRow(row).getCell(c).value)
    expect(cells(9)).toEqual(['المحتاج', 'نشتري', 'السعر', 'القيمة'])
    expect(cells(10)).toEqual([4, 3, 1, 3])
    expect(cells(11)).toEqual(['الإجمالي', 3, '', 3])
    expect(left?.name).toBe('بره الميزانية')
    const leftRow = (n: number) => [3, 12, 13].map((c) => left?.getRow(n).getCell(c).value)
    expect(leftRow(10)).toEqual(['NAL-01', 4, 360])
    expect(leftRow(11)).toEqual(['SCR-02', 4, 'من غير سعر'])
  })

  it('has a sheet for what is on the way, which the list leaves out', () => {
    const coming = [
      {
        item: item('SCR-03'),
        itemCode: 'SCR-03',
        ordered: 9,
        arrived: 2,
        left: 7,
        orderedOn: '2026-12-01',
      },
    ]
    const book = buildReorderPrint({ rows: [], coming, cover: 'شهر' })
    expect(book.worksheets.map((s) => s.name)).toEqual(['كشف الطلبات', 'في الطريق'])
    const cells = book.worksheets[1]?.getRow(10)
    expect([3, 7, 8, 9, 10].map((c) => cells?.getCell(c).value)).toEqual([
      'SCR-03',
      '01/12/2026',
      9,
      2,
      7,
    ])
  })
})
