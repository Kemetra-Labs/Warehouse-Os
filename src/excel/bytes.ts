import type ExcelJS from 'exceljs'
import { isTraining, PAPER_MARK } from '../training/mode'

/** The `.xlsx` file as bytes. One made in training says so at the head of every printed page. */
export async function workbookBytes(workbook: ExcelJS.Workbook): Promise<Uint8Array> {
  if (isTraining()) {
    workbook.eachSheet((sheet) => {
      sheet.headerFooter.oddHeader = `&C&"Arial,Bold"&16 ${PAPER_MARK}`
    })
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}

/** Windows, Excel and browsers refuse `\ / : * ? " < > |` in a file name. */
export function safeFileName(text: string): string {
  const printable = [...text].filter((c) => c.charCodeAt(0) >= 32).join('')
  const cleaned = printable.replace(/[\\/:*?"<>|]/g, '-').trim()
  return cleaned === '' ? 'ملف' : cleaned
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export interface XlsxFile {
  readonly fileName: string
  readonly bytes: Uint8Array
}

/** `نسخة-احتياطية-2026-10-12.xlsx`. Here, not in backup.ts, so asking for it loads no exceljs. */
export function backupFileName(day: string): string {
  return `نسخة-احتياطية-${day}.xlsx`
}
