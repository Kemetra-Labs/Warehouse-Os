import { describe, expect, it, vi } from 'vitest'
import {
  PICTURES_FOLDER,
  savePictures,
  saveWorkbook,
  type LastSave,
} from '../../../src/data/saveToFolder'
import { FakeFolder } from '../../helpers/fakeFolder'

const DAY = '2026-12-25'
const FILE = 'نسخة-احتياطية-2026-12-25.xlsx'
const bytes = (text: string) => new TextEncoder().encode(text)
const save = (dir: FakeFolder, text: string, entries: number, last: LastSave | null) =>
  saveWorkbook({ dir: dir.asHandle, day: DAY, bytes: bytes(text), entries, last })

describe('saveWorkbook', () => {
  it('writes one file a day, and the same day takes its place', async () => {
    const dir = new FakeFolder('نسخ')
    const first = await save(dir, 'one', 5, null)
    expect(first).toEqual({ file: FILE, entries: 5 })
    await save(dir, 'two', 6, first)
    expect([...dir.files.keys()]).toEqual([FILE])
    expect(await dir.files.get(FILE)!.text()).toBe('two')
  })

  it('never writes over a fuller copy: a store that lost documents gets a file of its own', async () => {
    const dir = new FakeFolder('نسخ')
    const full = await save(dir, 'full', 100, null)
    const less = await save(dir, 'less', 3, full)
    expect(less.file).toBe('نسخة-احتياطية-2026-12-25-2.xlsx')
    // From then on that one is this device's file of the day, however often the app opens.
    expect((await save(dir, 'again', 4, less)).file).toBe(less.file)
    expect(dir.files.size).toBe(2)
    expect(await dir.files.get(FILE)!.text()).toBe('full')
  })

  it('leaves alone a file of today that this device did not write', async () => {
    const dir = new FakeFolder('نسخ')
    dir.files.set(FILE, new Blob(['the other laptop']))
    expect((await save(dir, 'mine', 5, null)).file).not.toBe(FILE)
    expect(await dir.files.get(FILE)!.text()).toBe('the other laptop')
  })

  it('takes the place of an empty file that a cut-off save left', async () => {
    const dir = new FakeFolder('نسخ')
    dir.files.set(FILE, new Blob([]))
    expect((await save(dir, 'mine', 5, null)).file).toBe(FILE)
  })
})

describe('savePictures', () => {
  const jpeg = (text: string) => `data:image/jpeg;base64,${btoa(text)}`
  const list = ['a', 'b', 'c'].map((id) => ({ fileId: id, fileName: `ورقة ${id}.jpg` }))

  it('writes each picture once', async () => {
    const dir = new FakeFolder('نسخ')
    const read = vi.fn((id: string) => Promise.resolve({ url: jpeg(`pic ${id}`) }))
    expect(await savePictures(dir.asHandle, list, read)).toEqual({
      kept: 3,
      gone: 0,
      left: 0,
      failed: 0,
    })
    const sub = dir.folders.get(PICTURES_FOLDER)!
    expect(await sub.files.get('ورقة a.jpg')!.text()).toBe('pic a')
    read.mockClear()
    // The person can rename the readable part; the id at the end still says which it is.
    sub.files.set('اسم تاني b.jpg', sub.files.get('ورقة b.jpg')!)
    sub.files.delete('ورقة b.jpg')
    // Cut off while it was written: read again.
    sub.files.set('ورقة c.jpg', new Blob([]))
    expect(await savePictures(dir.asHandle, list, read)).toEqual({
      kept: 3,
      gone: 0,
      left: 0,
      failed: 0,
    })
    expect(read.mock.calls).toEqual([['c']])
  })

  it('counts what the store itself no longer holds, and stops when the network goes', async () => {
    const dir = new FakeFolder('نسخ')
    const read = vi.fn((id: string) =>
      Promise.resolve(id === 'a' ? ('gone' as const) : ('offline' as const)),
    )
    expect(await savePictures(dir.asHandle, list, read)).toEqual({
      kept: 0,
      gone: 1,
      left: 2,
      failed: 0,
    })
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('goes on past a picture that cannot be written, and stops when the folder is gone', async () => {
    const dir = new FakeFolder('نسخ')
    const read = vi.fn(() => Promise.resolve({ url: jpeg('pic') }))
    const sub = await dir.getDirectoryHandle(PICTURES_FOLDER, { create: true })
    sub.refuses = 'ورقة a'
    expect(await savePictures(dir.asHandle, list, read)).toEqual({
      kept: 2,
      gone: 0,
      left: 0,
      failed: 1,
    })
    sub.files.clear()
    sub.broken = new DOMException('full', 'QuotaExceededError')
    read.mockClear()
    expect(await savePictures(dir.asHandle, list, read)).toMatchObject({ kept: 0, failed: 3 })
    expect(read).toHaveBeenCalledOnce()
  })

  it('gives up on a picture the network never answers for', async () => {
    vi.useFakeTimers()
    try {
      const saving = savePictures(new FakeFolder('نسخ').asHandle, list, () => new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(await saving).toMatchObject({ kept: 0, left: 3 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('makes no folder when there are no pictures', async () => {
    const dir = new FakeFolder('نسخ')
    await savePictures(dir.asHandle, [], vi.fn())
    expect(dir.folders.size).toBe(0)
  })
})
