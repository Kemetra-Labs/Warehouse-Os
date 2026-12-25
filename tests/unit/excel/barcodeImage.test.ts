// @vitest-environment node
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ExcelJS from 'exceljs'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { beforeAll, expect, it } from 'vitest'
import { voucherCode } from '../../../src/domain/voucherCode'
import { code128Png } from '../../../src/excel/barcodeImage'
import { issuePrintFile } from '../../../src/excel/printIssue'
import { receiptPrintFile } from '../../../src/excel/printReceipt'
import { issueDoc, issueMovements, item, receiptDoc } from '../../helpers/exportFixtures'

beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm')
  const wasmBinary = new Uint8Array(readFileSync(wasm)).buffer
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true })
})

/** What the app's own barcode reader sees in the picture. */
async function read(png: Uint8Array): Promise<string[]> {
  const found = await readBarcodes(png, { formats: ['Code128'] })
  return found.map((r) => r.text)
}

async function pictureIn(bytes: Uint8Array): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(bytes.slice().buffer)
  expect(book.worksheets[0]?.getImages()).toHaveLength(1)
  return new Uint8Array(book.model.media[0]?.buffer as unknown as ArrayBuffer)
}

it('draws bars that a reader reads back', async () => {
  const url = code128Png('W-01AB2C3D')!
  expect(await read(Buffer.from(url.split(',')[1]!, 'base64'))).toEqual(['W-01AB2C3D'])
  expect(code128Png('إذن')).toBeNull()
})

it('is on the Excel file of a receipt and of an issue, with its code in letters', async () => {
  const items = [item('SCR-01'), item('SCR-02')]
  const receipt = receiptDoc()
  const batch = issueDoc()
  const files = [
    [receipt.id, await receiptPrintFile({ receipt, items })],
    [batch.id, await issuePrintFile({ batch, items, movements: issueMovements(batch) })],
  ] as const
  for (const [id, file] of files) {
    expect(await read(await pictureIn(file.bytes))).toEqual([voucherCode(id)])
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(file.bytes.slice().buffer)
    expect(book.worksheets[0]?.getCell('A5').value).toBe(voucherCode(id))
    expect(book.worksheets[0]?.headerFooter.oddFooter).toBe(`&C${voucherCode(id)}`)
  }
})
