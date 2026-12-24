import { expect, it } from 'vitest'
import {
  filesToDelete,
  pageName,
  pagesByReceipt,
  type InvoicePage,
} from '../../../src/domain/invoicePages'

const page = (id: string, receiptId: string, at: number, fileId = id): InvoicePage => ({
  id,
  receiptId,
  fileId,
  at,
})

it('gives each receipt its pages in the order they were taken', () => {
  const by = pagesByReceipt([page('b', 'r1', 2), page('c', 'r2', 1), page('a', 'r1', 1)])
  expect(by.get('r1')?.map((p) => p.id)).toEqual(['a', 'b'])
  expect(by.get('r2')?.map((p) => p.id)).toEqual(['c'])
  expect(by.get('r3')).toBeUndefined()
})

it('keeps a picture that a corrected copy still shows', () => {
  const old = page('a', 'r1', 1)
  const copy = page('z', 'r2', 1, 'a')
  expect(filesToDelete([old], [old, copy])).toEqual([])
  expect(filesToDelete([copy], [copy])).toEqual(['a'])
  expect(filesToDelete([old, copy], [old, copy])).toEqual(['a'])
})

it('names a download, with or without an invoice number', () => {
  expect(pageName(' 77 ', 2)).toBe('فاتورة 77 ورقة 2')
  expect(pageName('', 1)).toBe('فاتورة ورقة 1')
})
