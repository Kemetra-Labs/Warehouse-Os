import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CompanyDelivery from '../../../src/ui/screens/reports/CompanyDelivery'
import { flush } from '../../helpers/dom'
import { item, mov, receiptDoc } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  data: { items: [] as unknown[], movements: [] as unknown[], receipts: [] as unknown[] },
  orders: { orders: [] as unknown[], loaded: true, denied: false },
  past: { past: [] as unknown[], loaded: true, denied: false },
}))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/data/OrdersProvider', () => ({ useOrders: () => mocks.orders }))
vi.mock('../../../src/data/PastOrdersProvider', () => ({ usePastOrders: () => mocks.past }))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
  mocks.data = { items: [item('SCR-01', { supplier: 'النيل' })], movements: [], receipts: [] }
  mocks.orders = { orders: [], loaded: true, denied: false }
  mocks.past = { past: [], loaded: true, denied: false }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})
async function mount(query = ''): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/${query}`]}>
        <CompanyDelivery />
      </MemoryRouter>,
    ),
  )
  await flush()
}

const order = { itemCode: 'SCR-01', qty: 5, orderedOn: '2026-12-01', known: [] }

it('says how long a company takes, what is late, and what was short', async () => {
  mocks.orders.orders = [{ ...order, itemCode: 'SCR-02' }]
  mocks.data.items = [item('SCR-02', { supplier: 'النيل' })]
  mocks.past.past = [{ ...order, id: 'SCR-01_2026-12-01', closedOn: '2026-12-20', gaveUp: false }]
  mocks.data.movements = [
    mov({ supplier: 'النيل', businessDate: '2026-12-13', source: { kind: 'receipt', id: 'r1' } }),
  ]
  mocks.data.receipts = [receiptDoc({ supplier: 'النيل', businessDate: '2026-12-13' })]
  await mount()
  const cells = [...host.querySelectorAll('tbody td')].map((td) => td.textContent)
  expect(cells).toEqual([
    '1',
    'النيل',
    '12 يوم',
    '12 يوم',
    '1',
    '1',
    '21 يوم',
    '0',
    '14',
    '2',
    '14.3%',
  ])
  const card = host.querySelector('ul[aria-label="الشركات"] li')?.textContent
  expect(card).toContain('ناقص 2 من 14 (14.3%)')
  expect(card).toContain('لسه جاي صنف واحد · أقدمهم مستني من 21 يوم')
  expect(host.querySelector('tbody a')?.getAttribute('href')).toContain('/reports/companies?name=')
})

it('says where the days come from while no order came whole', async () => {
  mocks.data.receipts = [receiptDoc()]
  await mount()
  expect(host.textContent).toContain('لسه مفيش طلب متسجّل ووصل كله')
  expect(host.querySelectorAll('tbody td')[2]?.textContent).toBe('—')
})

it('says when the orders are not all known', async () => {
  mocks.past.loaded = false
  await mount()
  expect(host.textContent).toContain('ممكن تكون ناقصة')
  expect(host.textContent).toContain('مفيش طلبات ولا استلامات')
  mocks.past.denied = true
  await mount()
  expect(host.textContent).toContain('بعد نشر آخر نسخة')
})

it('looks only at the period asked for', async () => {
  mocks.data.receipts = [receiptDoc({ businessDate: '2026-07-01' })]
  await mount('?months=3')
  expect(host.querySelector('table')).toBeNull()
  await act(async () => {
    const select = host.querySelector('select')!
    select.value = '6'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(host.querySelector('table')).not.toBeNull()
})
