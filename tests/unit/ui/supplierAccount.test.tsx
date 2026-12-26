import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RepeatedDeliveries } from '../../../src/ui/screens/RepeatedDeliveries'
import SupplierAccount from '../../../src/ui/screens/reports/SupplierAccount'
import { flush } from '../../helpers/dom'
import { item, receiptDoc } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let host: HTMLDivElement
let root: Root
const other = receiptDoc({ id: 'r2', supplier: 'شركة النور', deliveryNo: '9' })

beforeEach(() => {
  mocks.data = {
    items: [item('SCR-01', { size: '3.5' }), item('SCR-02')],
    movements: [],
    receipts: [
      receiptDoc(),
      { ...other, lines: other.lines.slice(1) },
      receiptDoc({ id: 'r3', supplier: 'شركة قديمة', deliveryNo: '3', businessDate: '2026-01-05' }),
    ],
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(query: string): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/?${query}`]}>
        <SupplierAccount />
      </MemoryRouter>,
    ),
  )
  await flush()
}
const PERIOD = 'from=2026-10-01&to=2026-10-31'
const cells = (row: Element | null | undefined): (string | null)[] =>
  [...(row?.querySelectorAll('td') ?? [])].map((td) => td.textContent)

describe('the company statement', () => {
  it('lists the companies of the period with what each was short, and offers them all', async () => {
    await mount(PERIOD)
    expect(cells(host.querySelector('tbody tr'))).toEqual([
      '1',
      'شركة الأمل',
      'أذون: 1',
      '14',
      '12',
      '2',
      '0',
      '1,455.00',
      '251.00',
    ])
    expect(cells(host.querySelector('tfoot tr'))).toEqual([
      '18',
      '16',
      '2',
      '0',
      '1,655.00',
      '251.00',
    ])
    expect(host.querySelectorAll('option')).toHaveLength(4)
    expect(host.querySelector('footer')?.textContent).not.toContain('مندوب الشركة')
  })

  it('opens one from the list: the lines to ask for, its receipts, and a place to sign', async () => {
    await mount(PERIOD)
    await act(async () => host.querySelector<HTMLAnchorElement>('tbody a')?.click())
    const [differences, receipts] = host.querySelectorAll('table')
    expect(cells(differences?.querySelector('tbody tr'))).toEqual([
      '1',
      'SCR-01',
      'صنف SCR-01 · 3.5',
      'إذن \u200F\u200ED-77/2\u200E\u200F · فاتورة \u200F\u200EINV-9\u200E\u200F',
      '12/10/2026',
      '10',
      '8',
      'ناقص 2',
      '125.50',
      '251.00',
      'ناقص من المورد',
    ])
    expect(receipts?.querySelector('a')?.getAttribute('href')).toBe('/receive/r1')
    expect(host.querySelector('footer')?.textContent).toContain('مندوب الشركة')
  })

  it('says so when everything matched, and when the company sent nothing in the period', async () => {
    await mount(`name=شركة النور&${PERIOD}`)
    expect(host.textContent).toContain('كل اللي اتعدّ مطابق للفواتير')
    await act(async () => root.render(null))
    await mount(`name=شركة قديمة&${PERIOD}`)
    expect(host.textContent).toContain('مفيش استلامات معتمدة ولا مرتجع على التطبيق من شركة قديمة')
    expect(host.querySelector('select')?.value).toBe('شركة قديمة')
  })

  it('warns, on paper too, of missing pieces without a price and of pieces too many', async () => {
    const [short, full] = receiptDoc().lines
    mocks.data.receipts = [
      receiptDoc({
        lines: [
          { ...short!, priceMinor: 0 },
          { ...full!, countedQty: 5 },
        ],
      }),
    ]
    await mount(PERIOD)
    const notices = [...host.querySelectorAll('p')].filter((p) => p.className.includes('notice'))
    expect(notices.map((p) => p.textContent?.slice(0, 40))).toEqual([
      expect.stringContaining('2 قطعة ناقصة سعرها'),
      expect.stringContaining('1 قطعة جت زيادة'),
    ])
    expect(notices.every((p) => p.className.includes('keep'))).toBe(true)
  })

  it('is not final, on paper too, while one of its receipts is posted twice', async () => {
    const warning = () =>
      [...host.querySelectorAll('p')].find((p) => /مش نهائي/.test(p.textContent ?? ''))
    await mount(`name=شركة الأمل&${PERIOD}`)
    expect(warning()).toBeUndefined()
    mocks.data.receipts = [receiptDoc(), receiptDoc({ id: 'twin' })]
    await act(async () => root.render(null))
    await mount(`name=شركة الأمل&${PERIOD}`)
    expect(warning()?.textContent).toContain('إذن D-77/2')
    expect(warning()?.className).toContain('keep')
  })

  it('links the shortage to its follow-up, off the paper the company signs', async () => {
    await mount(PERIOD)
    const link = host.querySelector<HTMLAnchorElement>('a[href^="/reports/missing"]')
    expect(link?.textContent).toContain('تابع الناقص')
    expect(link?.closest('p')?.className).not.toContain('keep')
  })
})

describe('a delivery posted twice, on home', () => {
  const home = async (): Promise<void> => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <RepeatedDeliveries />
        </MemoryRouter>,
      ),
    )
  }
  it('links both, until one is cancelled', async () => {
    const twin = receiptDoc({ id: 'twin', businessDate: '2026-10-13' })
    mocks.data.receipts = [twin, receiptDoc()]
    await home()
    const links = [...host.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/receive/r1', '/receive/twin'])
    expect(links[0]?.textContent).toBe('1. شركة الأمل، 12/10/2026، 12 قطعة')
    mocks.data = { ...mocks.data, receipts: [{ ...twin, status: 'cancelled' }, receiptDoc()] }
    await home()
    expect(host.textContent).toBe('')
  })
})
