import { expect, it, vi } from 'vitest'
import type { PlannedOp } from '../../../src/data/importWriter'
import {
  INVOICE_PAGES,
  pictureFiles,
  planPictures,
  restorePictures,
  SIGNED_PAGES,
  type PictureStore,
} from '../../../src/data/restorePictures'

const page = (id: string, receiptId = 'r1', fileId = id) => ({ id, receiptId, fileId, at: 1 })
const file = (name: string, text = 'pic') => new File([text], name)

it('finds the pictures among everything else in the folder', () => {
  const found = pictureFiles([
    file('نسخة-احتياطية-2026-12-25.xlsx'),
    file('شركة فاتورة 7 ورقة 1 p1.jpg'),
    file('p2.jpg', ''),
  ])
  expect([...found.keys()]).toEqual(['p1'])
})

it('plans only the pages that are not there, and says which have no picture', () => {
  const plan = planPictures(
    INVOICE_PAGES,
    [page('p1'), page('p2'), page('p3'), page('c1', 'r2', 'p1')],
    pictureFiles([file('p1.jpg'), file('p2.jpg')]),
    [page('p2')],
  )
  expect(plan.pages.map((p) => p.id)).toEqual(['p1', 'c1'])
  expect(plan).toMatchObject({ already: 1, missing: 1 })
})

it('needs no file for a page whose picture is in the store already', () => {
  const plan = planPictures(INVOICE_PAGES, [page('p1'), page('c1', 'r2', 'p1')], new Map(), [
    page('p1'),
  ])
  expect(plan.pages.map((p) => p.id)).toEqual(['c1'])
  expect(plan.missing).toBe(0)
})

it('writes a picture with its first page, and never a second time', async () => {
  const commits: (readonly PlannedOp[])[] = []
  const store: PictureStore = {
    commit: (ops) => {
      commits.push(ops)
      return Promise.resolve()
    },
  }
  // The copy comes first in the file: its picture still belongs to the receipt it was taken for.
  const pages = [page('c1', 'r2', 'p1'), page('p1'), page('c9', 'r9', 'p9')]
  const files = pictureFiles([file('p1.jpg')])
  const plan = planPictures(INVOICE_PAGES, pages, files, [page('p9', 'r8')])
  const onProgress = vi.fn()
  expect(await restorePictures({ kind: INVOICE_PAGES, plan, files, store, onProgress })).toEqual({
    written: 3,
    skipped: 0,
  })
  expect(commits.map((ops) => ops.map((o) => `${o.collection}/${o.id}`))).toEqual([
    ['invoiceFiles/p1', 'invoicePages/p1'],
    ['invoicePages/c1'],
    ['invoicePages/c9'],
  ])
  expect(commits[0]![0]).toMatchObject({
    data: { id: 'p1', receiptId: 'r1', image: `data:image/jpeg;base64,${btoa('pic')}` },
    stamp: 'updatedAt',
  })
  expect(commits[0]![1]).toMatchObject({ data: page('p1'), stamp: null })
  expect(onProgress).toHaveBeenLastCalledWith({ doneOps: 3, totalOps: 3 })
})

it('leaves out a picture that cannot be read or is too large, and says how many', async () => {
  const gone = file('p1.jpg')
  gone.slice = () => {
    throw new DOMException('gone', 'NotFoundError')
  }
  const files = pictureFiles([gone, file('p2.jpg', 'x'.repeat(600_000)), file('p3.jpg')])
  const plan = planPictures(INVOICE_PAGES, [page('p1'), page('p2'), page('p3')], files, [])
  const commit = vi.fn().mockResolvedValue(undefined)
  expect(await restorePictures({ kind: INVOICE_PAGES, plan, files, store: { commit } })).toEqual({
    written: 1,
    skipped: 2,
  })
  expect(commit).toHaveBeenCalledOnce()
})

it('says it can be run again when the network goes', async () => {
  const files = pictureFiles([file('p1.jpg')])
  const plan = planPictures(INVOICE_PAGES, [page('p1')], files, [])
  const store = { commit: () => Promise.reject(new Error('offline')) }
  await expect(restorePictures({ kind: INVOICE_PAGES, plan, files, store })).rejects.toThrow(
    'اضغط استعادة تاني',
  )
})

it('puts the photo of a signed paper back with its page, as the rules take them', async () => {
  const signed = [
    { id: 's1', docId: 'r1', at: 1 },
    { id: 's2', docId: 'l1-B-x', at: 2 },
  ]
  const files = pictureFiles([file('استلام ورقة 1 s1.jpg'), file('s2.jpg')])
  const plan = planPictures(SIGNED_PAGES, signed, files, [signed[1]!])
  expect(plan).toMatchObject({ pages: [signed[0]], already: 1, missing: 0 })
  const commit = vi.fn().mockResolvedValue(undefined)
  await restorePictures({ kind: SIGNED_PAGES, plan, files, store: { commit } })
  expect(commit.mock.calls).toEqual([
    [
      [
        {
          collection: 'signedFiles',
          id: 's1',
          data: { id: 's1', docId: 'r1', image: `data:image/jpeg;base64,${btoa('pic')}` },
          stamp: 'updatedAt',
          movements: 0,
        },
        { collection: 'signedPages', id: 's1', data: signed[0], stamp: null, movements: 0 },
      ],
    ],
  ])
})
