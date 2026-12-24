import { beforeEach, expect, it, vi } from 'vitest'
import {
  addInvoicePage,
  copyInvoicePages,
  deleteDraftPages,
  deleteInvoicePage,
  readInvoiceFile,
} from '../../../src/data/repos/invoicePages'
import type { InvoicePage } from '../../../src/domain/invoicePages'

const m = vi.hoisted(() => ({
  batch: { set: vi.fn(), delete: vi.fn(), commit: vi.fn() },
  tx: { get: vi.fn(), delete: vi.fn() },
  read: vi.fn(),
  list: vi.fn(),
  cached: vi.fn(),
}))
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  collection: (_db: unknown, name: string) => name,
  where: (field: string, _op: string, value: string) => `${field}=${value}`,
  query: (...parts: string[]) => parts.join('?'),
  getDoc: m.read,
  getDocs: m.list,
  getDocsFromCache: m.cached,
  getDocsFromServer: m.list,
  runTransaction: (_db: unknown, run: (tx: unknown) => Promise<void>) => run(m.tx),
  writeBatch: () => m.batch,
}))

const own: InvoicePage = { id: 'a', receiptId: 'r1', fileId: 'a', at: 5 }
const borrowed: InvoicePage = { id: 'z', receiptId: 'r1', fileId: 'x', at: 6 }

beforeEach(() => {
  for (const fn of [...Object.values(m.batch), ...Object.values(m.tx), m.read, m.list, m.cached])
    fn.mockReset()
  m.batch.commit.mockResolvedValue(undefined)
  m.cached.mockResolvedValue({ docs: [] })
  m.list.mockResolvedValue({ docs: [own, borrowed].map((p) => ({ data: () => p })) })
})

it('writes a page and its picture in one batch', async () => {
  await addInvoicePage('r1', 'data:image/jpeg;base64,p', 5)
  const [[filePath, file], [pagePath, page]] = m.batch.set.mock.calls as [
    [string, { id: string; receiptId: string; image: string }],
    [string, InvoicePage],
  ]
  expect(filePath).toBe(`invoiceFiles/${page.fileId}`)
  expect(pagePath).toBe(`invoicePages/${page.id}`)
  expect(file).toMatchObject({ id: page.id, receiptId: 'r1', image: 'data:image/jpeg;base64,p' })
  expect(page).toMatchObject({ receiptId: 'r1', at: 5 })
  expect(m.batch.commit).toHaveBeenCalledOnce()
})

it('gives a corrected copy pages of its own on the same pictures', async () => {
  await copyInvoicePages('r1', 'r2')
  expect(m.list).toHaveBeenCalledExactlyOnceWith('invoicePages?receiptId=r1')
  const copies = m.batch.set.mock.calls.map((c) => c[1] as InvoicePage)
  expect(copies.map((c) => [c.receiptId, c.fileId, c.at])).toEqual([
    ['r2', 'a', 5],
    ['r2', 'x', 6],
  ])
  expect(new Set(['a', 'z', ...copies.map((c) => c.id)]).size).toBe(4)
  expect(m.batch.commit).toHaveBeenCalledTimes(2)
})

it('copies the pages this device holds without waiting for the network', async () => {
  m.cached.mockResolvedValue({ docs: [{ data: () => own }] })
  await copyInvoicePages('r1', 'r2')
  expect(m.list).not.toHaveBeenCalled()
  expect(m.batch.commit).toHaveBeenCalledOnce()
})

it('deletes a picture with its own page, never with one that borrows it', async () => {
  await deleteInvoicePage(own)
  expect(m.batch.delete.mock.calls).toEqual([['invoicePages/a'], ['invoiceFiles/a']])
  m.batch.delete.mockClear()
  await deleteInvoicePage(borrowed)
  expect(m.batch.delete.mock.calls).toEqual([['invoicePages/z']])
})

it('deletes the pages of a draft only while the server holds no entry of it', async () => {
  m.tx.get.mockResolvedValueOnce({ exists: () => true })
  await deleteDraftPages('r1')
  expect(m.tx.get).toHaveBeenCalledExactlyOnceWith('entries/r1')
  expect(m.tx.delete).not.toHaveBeenCalled()
  m.tx.get.mockResolvedValueOnce({ exists: () => false })
  await deleteDraftPages('r1')
  expect(m.tx.delete.mock.calls.flat()).toEqual([
    'invoicePages/a',
    'invoiceFiles/a',
    'invoicePages/z',
  ])
})

it('tells a deleted picture from one that cannot be read now', async () => {
  const answer = (data: unknown, fromCache: boolean) => ({
    data: () => data,
    metadata: { fromCache },
  })
  const image = 'data:image/jpeg;base64,p'
  m.read.mockResolvedValueOnce(answer({ id: 'a', image }, true))
  expect(await readInvoiceFile('a')).toEqual({ url: image })
  m.read.mockResolvedValueOnce(answer(undefined, false))
  expect(await readInvoiceFile('a')).toBe('gone')
  m.read.mockResolvedValueOnce(answer(undefined, true))
  expect(await readInvoiceFile('a')).toBe('offline')
  m.read.mockRejectedValueOnce(new Error('offline'))
  expect(await readInvoiceFile('a')).toBe('offline')
})
