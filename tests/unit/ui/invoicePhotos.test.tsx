import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhotoError } from '../../../src/data/shrinkPhoto'
import { pagesByReceipt, type InvoicePage } from '../../../src/domain/invoicePages'
import { InvoicePhotos } from '../../../src/ui/screens/receive/InvoicePhotos'
import { buttonByText, click, flush } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  pages: [] as InvoicePage[],
  loaded: true,
  denied: false,
  add: vi.fn(),
  remove: vi.fn(),
  read: vi.fn(),
  shrink: vi.fn(),
}))
vi.mock('../../../src/data/InvoicePagesProvider', () => ({
  useInvoicePages: () => ({
    byReceipt: pagesByReceipt(mocks.pages),
    loaded: mocks.loaded,
    denied: mocks.denied,
  }),
}))
vi.mock('../../../src/data/repos/invoicePages', () => ({
  addInvoicePage: mocks.add,
  deleteInvoicePage: mocks.remove,
  readInvoiceFile: mocks.read,
}))
vi.mock('../../../src/data/shrinkPhoto', async (original) => ({
  ...(await original<typeof import('../../../src/data/shrinkPhoto')>()),
  shrinkPage: mocks.shrink,
}))

const PICTURE = 'data:image/jpeg;base64,p'
const page = (id: string, at: number): InvoicePage => ({ id, receiptId: 'r1', fileId: id, at })
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.pages = []
  mocks.loaded = true
  mocks.denied = false
  mocks.add.mockReset().mockResolvedValue(undefined)
  mocks.remove.mockReset().mockResolvedValue(undefined)
  mocks.read.mockReset().mockResolvedValue({ url: PICTURE })
  mocks.shrink.mockReset().mockResolvedValue(PICTURE)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(over: { differs?: boolean; cancelled?: boolean } = {}): Promise<void> {
  await act(async () =>
    root.render(
      <InvoicePhotos receiptId="r1" invoiceNo="77" differs={false} cancelled={false} {...over} />,
    ),
  )
  await flush()
}
async function pick(...names: string[]): Promise<void> {
  const input = host.querySelector<HTMLInputElement>('input[multiple]')!
  const files = names.map((n) => new File(['x'], n))
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
  for (let i = 0; i < 4; i += 1) await flush()
}
const alertText = () => host.querySelector('[role=alert]')?.textContent

describe('InvoicePhotos', () => {
  it('saves every page that was picked, in order', async () => {
    await mount()
    await pick('1.jpg', '2.jpg')
    expect(mocks.add).toHaveBeenCalledTimes(2)
    const [first, second] = mocks.add.mock.calls
    expect(first?.slice(0, 2)).toEqual(['r1', PICTURE])
    expect(second?.[2]).toBeGreaterThan(first?.[2])
    expect(alertText()).toBeUndefined()
  })

  it('says which went wrong, and still saves the pages after a bad file', async () => {
    mocks.shrink.mockRejectedValueOnce(new PhotoError('مش مفهومة'))
    await mount()
    await pick('bad.txt', '2.jpg')
    expect(mocks.add).toHaveBeenCalledOnce()
    expect(alertText()).toBe('مش مفهومة')
    mocks.add.mockRejectedValueOnce(new Error('denied'))
    await pick('3.jpg')
    expect(alertText()).toContain('السيرفر رفض')
  })

  it('asks for the photo harder when the count differs, and only once it is known there is none', async () => {
    mocks.loaded = false
    await mount({ differs: true })
    expect(host.textContent).not.toContain('العدّ مختلف')
    mocks.loaded = true
    await mount({ differs: true })
    expect(host.textContent).toContain('العدّ مختلف')
    mocks.pages = [page('a', 1)]
    await mount({ differs: true })
    expect(host.textContent).not.toContain('العدّ مختلف')
  })

  it('opens a page, and deletes it only after asking', async () => {
    mocks.pages = [page('b', 2), page('a', 1)]
    await mount()
    click(buttonByText(host, 'ورقة 2'))
    await flush()
    expect(host.querySelector('[role=dialog] h2')?.textContent).toBe('فاتورة 77 · ورقة 2 من 2')
    expect(host.querySelector('[data-testid=invoice-page]')?.getAttribute('src')).toBe(PICTURE)
    click(buttonByText(host, 'امسح الصورة'))
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(buttonByText(host, 'لأ'))
    click(buttonByText(host, 'لأ'))
    expect(document.activeElement).toBe(buttonByText(host, 'امسح الصورة'))
    click(buttonByText(host, 'امسح الصورة'))
    click(buttonByText(host, 'أيوه، امسحها'))
    await flush()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(page('b', 2))
  })

  it('asks anew for each page, also after one that went while it was asked', async () => {
    mocks.pages = [page('a', 1), page('b', 2)]
    await mount()
    click(buttonByText(host, 'ورقة 1'))
    click(buttonByText(host, 'امسح الصورة'))
    mocks.pages = [page('b', 2)]
    await mount()
    click(buttonByText(host, 'ورقة 1'))
    expect(buttonByText(host, 'أيوه، امسحها')).toBeNull()
  })

  it('reads a page again when the network is back', async () => {
    mocks.pages = [page('a', 1)]
    mocks.read.mockResolvedValueOnce('offline')
    await mount()
    expect(host.textContent).toContain('محتاجة نت')
    await act(async () => void window.dispatchEvent(new Event('online')))
    await flush()
    expect(host.querySelector('li img')?.getAttribute('src')).toBe(PICTURE)
  })

  it('shows the photos of a cancelled receipt and takes no more', async () => {
    await mount({ cancelled: true })
    expect(host.textContent).toBe('')
    mocks.pages = [page('a', 1)]
    await mount({ cancelled: true })
    expect(host.querySelector('li img')).not.toBeNull()
    expect(host.querySelector('input[type=file]')).toBeNull()
    click(buttonByText(host, 'ورقة 1'))
    expect(buttonByText(host, 'امسح الصورة')).toBeNull()
  })

  it('says a picture was deleted, and does not promise it back', async () => {
    mocks.pages = [page('a', 1)]
    mocks.read.mockResolvedValue('gone')
    await mount()
    click(buttonByText(host, 'ورقة 1'))
    await flush()
    expect(host.querySelector('[role=dialog]')?.textContent).toContain('الصورة دي اتمسحت')
  })

  it('keeps telling a late refusal of one page after the next one is saved', async () => {
    let refuse: (e: Error) => void = () => undefined
    let shrunk: (url: string) => void = () => undefined
    mocks.add.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
    mocks.shrink
      .mockResolvedValueOnce(PICTURE)
      .mockReturnValueOnce(new Promise((resolve) => (shrunk = resolve)))
    await mount()
    await pick('1.jpg', '2.jpg')
    await act(() => new Promise((r) => setTimeout(r, 900)))
    refuse(new Error('denied'))
    await flush()
    shrunk(PICTURE)
    for (let i = 0; i < 4; i += 1) await flush()
    expect(mocks.add).toHaveBeenCalledTimes(2)
    expect(alertText()).toContain('السيرفر رفض')
  })

  it('takes none while the rules refuse them, and says why', async () => {
    mocks.denied = true
    await mount()
    expect(host.querySelectorAll('input:not(:disabled)')).toHaveLength(0)
    expect(host.textContent).toContain('صور الفواتير هتشتغل بعد')
  })
})
