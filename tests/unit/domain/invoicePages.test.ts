import { expect, it } from 'vitest'
import {
  ownsPicture,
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

it('leaves the picture that a corrected copy borrows', () => {
  expect(ownsPicture(page('a', 'r1', 1))).toBe(true)
  expect(ownsPicture(page('z', 'r2', 1, 'a'))).toBe(false)
})

it('names a download, with or without an invoice number', () => {
  expect(pageName(' 77 ', 2)).toBe('فاتورة 77 ورقة 2')
  expect(pageName('', 1)).toBe('فاتورة ورقة 1')
})
