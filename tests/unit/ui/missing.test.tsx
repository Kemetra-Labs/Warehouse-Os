import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pagesByReceipt, type InvoicePage } from '../../../src/domain/invoicePages'
import type { Settlement } from '../../../src/domain/missing'
import Missing from '../../../src/ui/screens/reports/Missing'
import { buttonByText, click, flush, inputByLabel, submit, type } from '../../helpers/dom'
import { item, receiptDoc } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  data: { receipts: [] as unknown[], items: [] as unknown[] },
  side: { settlements: [] as unknown[], loaded: true, confirmed: true, denied: false },
  add: vi.fn((_s: unknown) => Promise.resolve()),
  remove: vi.fn((_id: string) => Promise.resolve()),
  pages: [] as InvoicePage[],
}))

vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/data/SettlementsProvider', () => ({ useSettlements: () => mocks.side }))
vi.mock('../../../src/data/InvoicePagesProvider', () => ({
  useInvoicePages: () => ({ byReceipt: pagesByReceipt(mocks.pages) }),
}))
vi.mock('../../../src/data/repos/invoicePages', () => ({
  readInvoiceFile: (id: string) => Promise.resolve({ url: `data:image/jpeg;base64,${id}` }),
}))
vi.mock('../../../src/data/repos/settlements', () => ({
  addSettlement: mocks.add,
  removeSettlement: mocks.remove,
}))

const base = receiptDoc().lines[0]!
const short = receiptDoc({
  id: 'r1',
  deliveryNo: 'D-1',
  businessDate: '2026-10-10',
  lines: [{ ...base, invoicedQty: 10, countedQty: 7, priceMinor: 1_000 }],
})
const later = receiptDoc({
  id: 'r2',
  deliveryNo: 'D-2',
  businessDate: '2026-10-15',
  lines: [{ ...base, invoicedQty: 2, countedQty: 2 }],
})

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.data = { receipts: [short, later], items: [item('SCR-01', { nameAr: 'مسمار' })] }
  mocks.side = { settlements: [], loaded: true, confirmed: true, denied: false }
  mocks.pages = []
  mocks.add.mockClear()
  mocks.remove.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  host.remove()
  document.querySelectorAll('[role="dialog"]').forEach((d) => d.remove())
})

async function mount(): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Missing />
      </MemoryRouter>,
    ),
  )
  await flush()
}

const list = (label: string) => host.querySelector(`ul[aria-label="${label}"]`)
const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!
const open = async () => {
  click(buttonByText(host, 'اقفل الناقص ده'))
  await flush()
}

describe('following the missing pieces', () => {
  it('lists what is still owed, on screen and on the claim', async () => {
    await mount()
    expect(list('ناقص مستني')?.textContent).toContain('الباقي 3 من 3')
    expect(host.querySelector('table[aria-label="الناقص المطلوب"]')?.textContent).toContain('مسمار')
  })

  it('shows the photographed invoice of a shortage that has one', async () => {
    await mount()
    expect(buttonByText(host, 'صورة الفاتورة')).toBeNull()
    act(() => root.unmount())
    root = createRoot(host)
    mocks.pages = ['a', 'b'].map((id, at) => ({ id, receiptId: 'r1', fileId: id, at }))
    await mount()
    click(buttonByText(host, 'صورة الفاتورة'))
    await flush()
    const shown = [...dialog().querySelectorAll('img')].map((i) => i.getAttribute('src'))
    expect(shown).toEqual(['data:image/jpeg;base64,a', 'data:image/jpeg;base64,b'])
  })

  it('closes pieces with the later receipt that brought them', async () => {
    await mount()
    await open()
    const form = dialog().querySelector('form')
    submit(form)
    expect(mocks.add).not.toHaveBeenCalled()
    expect(dialog().textContent).toContain('اختار الإذن')
    click(dialog().querySelector<HTMLInputElement>('input[type="radio"]'))
    submit(form)
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        receiptId: 'r1',
        itemCode: 'SCR-01',
        kind: 'came',
        ref: 'r2',
        qty: 2,
        day: '2026-10-15',
      }),
    )
  })

  it('closes pieces with a credit note, never more than remain', async () => {
    await mount()
    await open()
    click(buttonByText(dialog(), 'اتخصم بإشعار'))
    type(inputByLabel(dialog(), 'رقم إشعار الخصم'), 'CN-4')
    type(inputByLabel(dialog(), 'كام قطعة'), '5')
    submit(dialog().querySelector('form'))
    expect(mocks.add).not.toHaveBeenCalled()
    type(inputByLabel(dialog(), 'كام قطعة'), '3')
    submit(dialog().querySelector('form'))
    expect(mocks.add).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'credit', ref: 'CN-4', qty: 3 }),
    )
  })

  it('keeps a closed shortage aside, and takes a settlement back on the second tap', async () => {
    const settlement: Settlement = {
      id: 's1',
      receiptId: 'r1',
      itemCode: 'SCR-01',
      supplier: short.supplier,
      deliveryNo: 'D-1',
      kind: 'dropped',
      qty: 3,
      day: '2026-10-20',
      ref: 'اتفاق',
    }
    mocks.side.settlements = [settlement]
    await mount()
    expect(list('ناقص مستني')).toBeNull()
    expect(list('ناقص اتقفل')?.textContent).toContain('اتشال: اتفاق')
    click(buttonByText(host, 'امسح'))
    expect(mocks.remove).not.toHaveBeenCalled()
    click(buttonByText(host, 'أكّد المسح'))
    expect(mocks.remove).toHaveBeenCalledWith('s1')
  })

  it('warns on the claim when the same paper was posted twice', async () => {
    mocks.data = { ...mocks.data, receipts: [short, { ...short, id: 'r1-again' }] }
    await mount()
    expect(host.textContent).toContain('إذن متسجّل أكتر من مرة')
  })

  it('shows a closing whose receipt is gone, so that it can be taken back', async () => {
    mocks.side.settlements = [
      {
        id: 's9',
        receiptId: 'gone',
        itemCode: 'SCR-01',
        supplier: short.supplier,
        deliveryNo: '',
        kind: 'credit',
        qty: 1,
        day: '2026-10-20',
        ref: 'CN-1',
      } satisfies Settlement,
    ]
    await mount()
    expect(list('تقفيلات من غير إذن')?.textContent).toContain('مسمار')
  })

  it('does not save pieces from a receipt cancelled while the sheet was open', async () => {
    await mount()
    await open()
    click(dialog().querySelector<HTMLInputElement>('input[type="radio"]'))
    mocks.data = { ...mocks.data, receipts: [short, { ...later, status: 'cancelled' }] }
    await mount()
    submit(dialog().querySelector('form'))
    expect(mocks.add).not.toHaveBeenCalled()
  })

  it('offers no closing before the settlements are known or while the server refuses them', async () => {
    mocks.side.loaded = false
    await mount()
    expect(buttonByText(host, 'اقفل الناقص ده')).toBeNull()
    expect(host.textContent).toContain('لسه ما عرفناش اللي اتقفل')
  })

  it('moves to the new day when left open past midnight', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T21:59:50Z'), toFake: ['Date', 'setInterval'] })
    await mount()
    expect(host.textContent).toContain('لحد 23/12/2026')
    act(() => void vi.advanceTimersByTime(30_000))
    expect(host.textContent).toContain('لحد 24/12/2026')
  })
})
