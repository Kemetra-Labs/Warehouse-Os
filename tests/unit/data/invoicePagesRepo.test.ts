import { beforeEach, expect, it, vi } from 'vitest'
import {
  addInvoicePage,
  copyInvoicePages,
  deleteInvoicePages,
} from '../../../src/data/repos/invoicePages'
import type { InvoicePage } from '../../../src/domain/invoicePages'

const batch = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn(), commit: vi.fn() }))
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  writeBatch: () => batch,
}))

beforeEach(() => {
  for (const fn of Object.values(batch)) fn.mockReset()
  batch.commit.mockResolvedValue(undefined)
})

const old: InvoicePage = { id: 'a', receiptId: 'r1', fileId: 'a', at: 5 }

it('writes a page and its picture in one batch', async () => {
  await addInvoicePage('r1', 'data:image/jpeg;base64,p', 5)
  const [[filePath, file], [pagePath, page]] = batch.set.mock.calls as [
    [string, { id: string; image: string }],
    [string, InvoicePage],
  ]
  expect(filePath).toBe(`invoiceFiles/${page.fileId}`)
  expect(pagePath).toBe(`invoicePages/${page.id}`)
  expect(file).toMatchObject({ id: page.fileId, image: 'data:image/jpeg;base64,p' })
  expect(page).toMatchObject({ receiptId: 'r1', at: 5 })
  expect(batch.commit).toHaveBeenCalledOnce()
})

it('gives a corrected copy pages of its own on the same picture, which outlives the old page', async () => {
  await copyInvoicePages([old], 'r2')
  const copy = batch.set.mock.calls[0]?.[1] as InvoicePage
  expect(copy).toEqual({ id: copy.id, receiptId: 'r2', fileId: 'a', at: 5 })
  expect(copy.id).not.toBe('a')
  await deleteInvoicePages([old], [old, copy])
  expect(batch.delete.mock.calls).toEqual([['invoicePages/a']])
  batch.delete.mockClear()
  await deleteInvoicePages([copy], [copy])
  expect(batch.delete.mock.calls).toEqual([[`invoicePages/${copy.id}`], ['invoiceFiles/a']])
})

it('writes nothing for a receipt with no photos', async () => {
  await copyInvoicePages([], 'r2')
  await deleteInvoicePages([], [old])
  expect(batch.commit).not.toHaveBeenCalled()
})
