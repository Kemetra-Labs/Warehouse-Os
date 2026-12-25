import { beforeEach, expect, it, vi } from 'vitest'
import {
  addSignedPage,
  deleteSignedPage,
  readSignedFile,
} from '../../../src/data/repos/signedPages'

const m = vi.hoisted(() => ({
  batch: { set: vi.fn(), delete: vi.fn(), commit: vi.fn() },
  read: vi.fn(),
}))
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: m.read,
  writeBatch: () => m.batch,
}))
const image = 'data:image/jpeg;base64,p'

beforeEach(() => {
  for (const fn of [...Object.values(m.batch), m.read]) fn.mockReset()
  m.batch.commit.mockResolvedValue(undefined)
})

it('writes a page and its picture in one batch, and deletes both', async () => {
  await addSignedPage('sr-1', image, 5)
  const [[filePath, file], [pagePath, page]] = m.batch.set.mock.calls as [
    [string, { id: string }],
    [string, { id: string }],
  ]
  expect(filePath).toBe(`signedFiles/${page.id}`)
  expect(pagePath).toBe(`signedPages/${page.id}`)
  expect(file).toMatchObject({ id: page.id, docId: 'sr-1', image })
  expect(page).toEqual({ id: page.id, docId: 'sr-1', at: 5 })
  expect(m.batch.commit).toHaveBeenCalledOnce()
  await deleteSignedPage('a')
  expect(m.batch.delete.mock.calls).toEqual([['signedPages/a'], ['signedFiles/a']])
})

it('tells a deleted picture from one that cannot be read now', async () => {
  const answer = (data: unknown, fromCache: boolean) => ({
    data: () => data,
    metadata: { fromCache },
  })
  m.read.mockResolvedValueOnce(answer({ id: 'a', image }, true))
  expect(await readSignedFile('a')).toEqual({ url: image })
  m.read.mockResolvedValueOnce(answer(undefined, false))
  expect(await readSignedFile('a')).toBe('gone')
  m.read.mockResolvedValueOnce(answer(undefined, true))
  expect(await readSignedFile('a')).toBe('offline')
  m.read.mockRejectedValueOnce(new Error('offline'))
  expect(await readSignedFile('a')).toBe('offline')
})
