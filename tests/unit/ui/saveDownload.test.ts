import { afterEach, describe, expect, it, vi } from 'vitest'
import { canChoosePlace, saveXlsxTo } from '../../../src/ui/screens/saveDownload'

const file = { fileName: 'a.xlsx', bytes: new Uint8Array([1, 2]) }

function picker(write: () => Promise<void> = () => Promise.resolve()) {
  const out = {
    write: vi.fn(write),
    close: vi.fn(() => Promise.resolve()),
    abort: vi.fn(() => Promise.resolve()),
  }
  const show = vi.fn(() => Promise.resolve({ createWritable: () => Promise.resolve(out) }))
  vi.stubGlobal('showSaveFilePicker', show)
  return { out, show }
}

afterEach(() => vi.unstubAllGlobals())

describe('saveXlsxTo', () => {
  it('asks for the place before it builds the file, then writes it', async () => {
    const { out, show } = picker()
    const build = vi.fn(() => Promise.resolve(file))
    await expect(saveXlsxTo('b.xlsx', build)).resolves.toBe(true)
    expect(show.mock.invocationCallOrder[0]).toBeLessThan(build.mock.invocationCallOrder[0]!)
    expect(out.write).toHaveBeenCalledWith(file.bytes)
    expect(out.close).toHaveBeenCalledTimes(1)
  })

  it('answers false and builds nothing when the question is closed', async () => {
    vi.stubGlobal('showSaveFilePicker', () =>
      Promise.reject(new DOMException('closed', 'AbortError')),
    )
    const build = vi.fn(() => Promise.resolve(file))
    await expect(saveXlsxTo('b.xlsx', build)).resolves.toBe(false)
    expect(build).not.toHaveBeenCalled()
  })

  it('drops the half-written copy and fails when the write fails', async () => {
    const { out } = picker(() => Promise.reject(new Error('disk full')))
    await expect(saveXlsxTo('b.xlsx', () => Promise.resolve(file))).rejects.toThrow('disk full')
    expect(out.abort).toHaveBeenCalledTimes(1)
    expect(out.close).not.toHaveBeenCalled()
  })

  it('knows when the browser cannot ask', async () => {
    expect(canChoosePlace()).toBe(false)
    await expect(saveXlsxTo('b.xlsx', () => Promise.resolve(file))).rejects.toThrow('cannot choose')
  })
})
