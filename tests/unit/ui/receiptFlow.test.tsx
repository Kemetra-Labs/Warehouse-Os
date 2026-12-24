import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pagesByReceipt, type InvoicePage } from '../../../src/domain/invoicePages'
import type { ReceiptDraft } from '../../../src/domain/receipt'
import { buttonByText, click, flush, inputByLabel, submit, type } from '../../helpers/dom'
import { draftWith, goodLine, ITEM_A, ITEMS, TODAY } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({
  saveDraft: vi.fn<(id: string, draft: unknown) => Promise<void>>(() => Promise.resolve()),
  postReceipt: vi.fn(),
  getReceipt: vi.fn(),
  deleteDraftDoc: vi.fn(() => Promise.resolve()),
  receipts: [] as unknown[],
  pages: [] as InvoicePage[],
  copyPages: vi.fn((_pages: readonly InvoicePage[], _to: string) => Promise.resolve()),
  deletePages: vi.fn(() => Promise.resolve()),
}))
vi.mock('../../../src/data/InvoicePagesProvider', () => ({
  useInvoicePages: () => ({
    pages: h.pages,
    byReceipt: pagesByReceipt(h.pages),
    loaded: true,
    denied: false,
  }),
}))
vi.mock('../../../src/data/repos/invoicePages', () => ({
  copyInvoicePages: h.copyPages,
  deleteInvoicePages: h.deletePages,
  readInvoiceFile: () => Promise.resolve('offline'),
}))
vi.mock('../../../src/data/repos/receipts', () => ({
  saveDraft: h.saveDraft,
  postReceipt: h.postReceipt,
  getReceipt: h.getReceipt,
  cancelReceiptDoc: vi.fn(),
}))
vi.mock('../../../src/data/repos/entries', () => ({ deleteDraftDoc: h.deleteDraftDoc }))
vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'u' } } }),
}))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({ items: ITEMS, receipts: h.receipts, outbox: {}, movements: [] }),
}))
vi.mock('../../../src/data/deviceId', () => ({ getDeviceId: () => 'dev' }))
vi.mock('../../../src/domain/dates', async (orig) => ({
  ...(await orig<object>()),
  cairoToday: () => TODAY,
}))

const { default: ReceiptFlow } = await import('../../../src/ui/screens/ReceiptFlow')

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  h.saveDraft.mockClear()
  h.postReceipt.mockReset()
  h.getReceipt.mockReset()
  h.deleteDraftDoc.mockClear()
  h.receipts = []
  h.pages = []
  h.copyPages.mockClear()
  h.deletePages.mockClear()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

function mountAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/receive/:id?', element: <ReceiptFlow /> },
      { path: '/', element: <p>home</p> },
    ],
    { initialEntries: [path] },
  )
  act(() => root.render(<RouterProvider router={router} />))
  return router
}

const savedCalls = (): [string, ReceiptDraft][] =>
  h.saveDraft.mock.calls as unknown as [string, ReceiptDraft][]

describe('ReceiptFlow', () => {
  it('the ✕ goes home', async () => {
    const router = mountAt('/receive')
    await flush()
    click(host.querySelector('button[aria-label^="خروج"]'))
    await flush()
    expect(router.state.location.pathname).toBe('/')
  })

  it('"استلام جديد" after posting starts a fresh receipt under a new id', async () => {
    vi.useFakeTimers()
    h.postReceipt.mockResolvedValue({ ok: true, warnings: [], committed: new Promise(() => {}) })
    const router = mountAt('/receive')
    await flush()
    type(inputByLabel(host, 'الشركة'), 'شركة س')
    submit(host.querySelector('form'))
    // A typed page number opens the item; the invoiced quantity makes the line ready.
    type(host.querySelector('[role="search"] input'), '1')
    submit(host.querySelector('[role="search"]'))
    type(inputByLabel(host, 'الكمية في الفاتورة'), '1')
    click(buttonByText(host, 'راجع'))
    await flush()
    // No delivery number (nor a price): posting waits until that is accepted.
    expect(host.textContent).toContain('رقم الإذن مش مكتوب')
    expect(buttonByText(host, 'اعتماد')?.disabled).toBe(true)
    click(host.querySelector('input[type="checkbox"]'))
    click(buttonByText(host, 'اعتماد'))
    click(buttonByText(host, 'اعتمد الإذن'))
    await flush()
    await flush()
    const firstId = (h.postReceipt.mock.calls[0]?.[0] as { id: string }).id
    click(buttonByText(host, 'استلام جديد'))
    await flush()
    expect(router.state.location.pathname).toBe('/receive')
    expect(router.state.location.search).toBe('')
    expect(buttonByText(host, 'ابدأ العدّ')).not.toBeNull()
    type(inputByLabel(host, 'الشركة'), 'شركة ص')
    submit(host.querySelector('form'))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    const last = savedCalls().at(-1)
    expect(last?.[1].supplier).toBe('شركة ص')
    expect(last?.[0]).not.toBe(firstId)
  })

  it('keeps a receipt posted here read-only after the browser back', async () => {
    h.getReceipt.mockResolvedValue({
      id: 'R1',
      status: 'draft',
      ...draftWith([goodLine(1, ITEM_A)]),
    })
    h.postReceipt.mockResolvedValue({ ok: true, warnings: [], committed: new Promise(() => {}) })
    const router = mountAt('/receive/R1')
    await flush()
    await flush()
    click(buttonByText(host, 'راجع'))
    await flush()
    click(buttonByText(host, 'اعتماد'))
    expect(h.postReceipt).not.toHaveBeenCalled() // اعتماد asks once more first
    click(buttonByText(host, 'اعتمد الإذن'))
    await flush()
    await flush()
    expect(h.postReceipt).toHaveBeenCalledTimes(1)

    await act(async () => {
      await router.navigate(-1)
    })
    await flush()
    expect(router.state.location.search).toBe('')
    expect(buttonByText(host, 'راجع')).toBeNull()
    expect(buttonByText(host, 'اعتماد')).toBeNull()
    expect(host.querySelector('h1')?.textContent).toBe('استلام · إذن 19808953')
  })

  it('never keeps a taken number that was free while the company was half typed', async () => {
    vi.useFakeTimers()
    h.receipts = [{ id: 'B', deliveryNo: '555', supplier: 'شركة س', status: 'posted' }]
    mountAt('/receive')
    await flush()
    const saved = async () => {
      await act(async () => {
        vi.advanceTimersByTime(1000)
      })
      return savedCalls().at(-1)?.[1]
    }
    type(inputByLabel(host, 'رقم الإذن'), '555')
    type(inputByLabel(host, 'الشركة'), 'شركة')
    expect((await saved())?.deliveryNo).toBe('555')
    type(inputByLabel(host, 'الشركة'), 'شركة س')
    expect(await saved()).toMatchObject({ supplier: 'شركة س', deliveryNo: '' })
    type(inputByLabel(host, 'الشركة'), 'شركة ص')
    expect(await saved()).toMatchObject({ supplier: 'شركة ص', deliveryNo: '555' })
  })

  it('coming back from another receipt opens the draft that was left, from the store', async () => {
    vi.useFakeTimers()
    h.receipts = [{ id: 'B', deliveryNo: '555', supplier: 'شركة س', status: 'posted' }]
    h.getReceipt.mockImplementation((id: string) =>
      Promise.resolve(
        id === 'B'
          ? {
              id,
              status: 'posted',
              ...draftWith([goodLine(1, ITEM_A)], { deliveryNo: '555' }),
            }
          : {
              id,
              status: 'draft',
              ...savedCalls()
                .filter(([saved]) => saved === id)
                .at(-1)?.[1],
            },
      ),
    )
    const router = mountAt('/receive')
    await flush()
    // Step 1: the header, typed in the screen itself; "ابدأ العدّ" goes on to counting.
    type(inputByLabel(host, 'الشركة'), 'شركة س')
    submit(host.querySelector('form'))
    expect(buttonByText(host, 'ابدأ العدّ')).toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    const firstId = savedCalls()[0]?.[0]
    expect(savedCalls()[0]?.[1].supplier).toBe('شركة س')

    // A delivery number another receipt already holds opens that receipt.
    click(buttonByText(host, 'بيانات الإذن'))
    type(inputByLabel(host, 'رقم الإذن'), '555')
    submit(host.querySelector('form'))
    await flush()
    await flush()
    expect(router.state.location.pathname).toBe('/receive/B')

    await act(async () => {
      await router.navigate(-1)
    })
    await flush()
    await flush()
    expect(router.state.location.pathname).toBe(`/receive/${firstId}`)
    expect(host.textContent).toContain('شركة س')

    // The + starts another one, never under the first id.
    await act(async () => {
      await router.navigate('/receive')
    })
    await flush()
    expect(buttonByText(host, 'ابدأ العدّ')).not.toBeNull() // a blank draft: step 1 again
    type(inputByLabel(host, 'رقم الفاتورة'), '77')
    submit(host.querySelector('form'))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    const last = savedCalls().at(-1)
    expect(last?.[1].invoiceNo).toBe('77')
    expect(last?.[0]).not.toBe(firstId)
  })

  it('takes its own address once saved, with the screen left as it is', async () => {
    vi.useFakeTimers()
    const router = mountAt('/receive')
    await flush()
    const field = inputByLabel(host, 'الشركة')
    type(field, 'شركة س')
    submit(host.querySelector('form'))
    const search = host.querySelector('[role="search"] input')
    type(search, 'صنف')
    expect(router.state.location.pathname).toBe('/receive')
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    await flush()
    expect(router.state.location.pathname).toBe(`/receive/${savedCalls()[0]?.[0]}`)
    // The same screen, not one opened again from the store.
    expect(h.getReceipt).not.toHaveBeenCalled()
    expect(host.querySelector('[role="search"] input')).toBe(search)
    expect((search as HTMLInputElement).value).toBe('صنف')
  })

  it('deletes a draft after asking, and nothing saves it again', async () => {
    vi.useFakeTimers()
    const router = mountAt('/receive')
    await flush()
    expect(buttonByText(host, 'امسح المسودة دي')).toBeNull() // nothing typed yet
    type(inputByLabel(host, 'الشركة'), 'شركة س')
    submit(host.querySelector('form'))
    type(host.querySelector('[role="search"] input'), '1')
    submit(host.querySelector('[role="search"]'))
    type(inputByLabel(host, 'الكمية في الفاتورة'), '1')
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    const id = savedCalls()[0]?.[0]
    const saves = savedCalls().length
    click(buttonByText(host, 'امسح المسودة دي'))
    expect(h.deleteDraftDoc).not.toHaveBeenCalled()
    click(buttonByText(host, 'أيوه، امسحها'))
    await flush()
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(h.deleteDraftDoc).toHaveBeenCalledWith(id)
    expect(router.state.location.pathname).toBe('/')
    expect(savedCalls()).toHaveLength(saves) // the ready open line did not bring it back
  })

  it('takes the photos of its invoice along: away with a draft, and to a corrected copy', async () => {
    const page = { id: 'p', receiptId: 'D', fileId: 'p', at: 1 }
    h.pages = [page, { ...page, id: 'q', receiptId: 'other' }]
    const draft = { id: 'D', status: 'draft', ...draftWith([goodLine(1, ITEM_A)]) }
    h.getReceipt.mockResolvedValue(draft)
    mountAt('/receive/D')
    await flush()
    await flush()
    click(buttonByText(host, 'امسح المسودة دي'))
    click(buttonByText(host, 'أيوه، امسحها'))
    await flush()
    expect(h.deletePages).toHaveBeenCalledExactlyOnceWith([page], h.pages)

    act(() => root.unmount())
    root = createRoot(host)
    const cancelled = { ...draft, status: 'cancelled', cancelReason: 'غلط' }
    h.receipts = [cancelled]
    h.getReceipt.mockResolvedValue(cancelled)
    const router = mountAt('/receive/D')
    await flush()
    await flush()
    click(buttonByText(host, 'اعمل نسخة مصححة'))
    await flush()
    const copyId = router.state.location.pathname.split('/').at(-1)
    expect(copyId).not.toBe('D')
    expect(h.copyPages).toHaveBeenCalledExactlyOnceWith([page], copyId)
  })

  it('leaves the photos when the other device posted the draft, or that cannot be known', async () => {
    const page = { id: 'p', receiptId: 'D', fileId: 'p', at: 1 }
    const draft = { id: 'D', status: 'draft', ...draftWith([goodLine(1, ITEM_A)]) }
    h.pages = [page]
    h.getReceipt.mockResolvedValue(draft)
    const online = vi.spyOn(navigator, 'onLine', 'get')
    for (const [status, connected] of [
      ['posted', true],
      ['draft', false],
    ] as const) {
      h.receipts = [{ ...draft, status }]
      online.mockReturnValue(connected)
      mountAt('/receive/D')
      await flush()
      await flush()
      click(buttonByText(host, 'امسح المسودة دي'))
      click(buttonByText(host, 'أيوه، امسحها'))
      await flush()
      act(() => root.unmount())
      root = createRoot(host)
    }
    online.mockRestore()
    expect(h.deleteDraftDoc).toHaveBeenCalledTimes(2)
    expect(h.deletePages).not.toHaveBeenCalled()
  })

  it('a reason picked for a difference that is gone is not posted', async () => {
    h.postReceipt.mockResolvedValue({ ok: true, warnings: [], committed: new Promise(() => {}) })
    h.getReceipt.mockResolvedValue({
      id: 'D',
      status: 'draft',
      ...draftWith([goodLine(1, ITEM_A, { diffReason: 'ناقص من المورد' })]),
    })
    mountAt('/receive/D?step=review')
    await flush()
    await flush()
    click(buttonByText(host, 'اعتماد'))
    click(buttonByText(host, 'اعتمد الإذن'))
    await flush()
    const { draft } = h.postReceipt.mock.calls[0]?.[0] as { draft: ReceiptDraft }
    expect(draft.lines[0]?.diffReason).toBeNull()
  })

  it('stops saving a draft deleted on another device, and says so', async () => {
    vi.useFakeTimers()
    h.receipts = [{ id: 'D', deliveryNo: '1', supplier: 'شركة س', status: 'draft' }]
    h.getReceipt.mockResolvedValue({
      id: 'D',
      status: 'draft',
      ...draftWith([goodLine(1, ITEM_A)]),
    })
    const router = mountAt('/receive/D?step=review')
    await flush()
    await flush()
    h.receipts = []
    await act(async () => {
      await router.navigate('/receive/D?step=review&again=1')
      vi.advanceTimersByTime(1000)
    })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('اتمسحت من جهاز تاني')
    expect(h.saveDraft).not.toHaveBeenCalled()
  })

  it('offers to delete a saved draft that was emptied', async () => {
    h.receipts = [{ id: 'E', deliveryNo: '', supplier: '', status: 'draft' }]
    h.getReceipt.mockResolvedValue({
      id: 'E',
      status: 'draft',
      ...draftWith([], { supplier: '', deliveryNo: '', invoiceNo: '' }),
    })
    mountAt('/receive/E')
    await flush()
    await flush()
    expect(buttonByText(host, 'امسح المسودة دي')).not.toBeNull()
  })
})
