import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOnline } from '../../../src/app/useOnline'
import { Today } from '../../../src/ui/screens/Today'
import { item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  rows: [] as unknown[],
  orders: {} as Record<string, unknown>,
  settlements: {} as Record<string, unknown>,
  signed: {} as Record<string, unknown>,
}))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/data/useLedger', () => ({ useLedger: () => ({ rows: mocks.rows }) }))
vi.mock('../../../src/data/OrdersProvider', () => ({ useOrders: () => mocks.orders }))
vi.mock('../../../src/data/SettlementsProvider', () => ({
  useSettlements: () => mocks.settlements,
}))
vi.mock('../../../src/data/SignedPagesProvider', () => ({
  useSignedPages: () => mocks.signed,
}))

vi.mock('../../../src/app/useOnline', () => ({ useOnline: vi.fn(() => true) }))

const known = { loaded: true, confirmed: true, denied: false }
const plate = item('SCR-01', { nameAr: 'مسمار' })
const base = receiptDoc().lines[0]!
const short = receiptDoc({
  businessDate: '2026-12-12',
  lines: [{ ...base, invoicedQty: 5, countedQty: 3 }],
})
const lent = mov({
  id: 'ln-a-L1',
  type: 'تسوية',
  qty: -2,
  businessDate: '2026-12-20',
  supplier: 'مستشفى النور',
  source: { kind: 'manual', id: 'ln-a' },
})
const batch = (batchNo: string, expiry: string) =>
  mov({ batchNo, expiry, source: { kind: 'receipt', id: `r-${batchNo}` } })
const order = (orderedOn: string) => ({ itemCode: 'SCR-01', qty: 4, orderedOn, known: [] })

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
  mocks.data = { items: [plate], movements: [], receipts: [], issueBatches: [] }
  mocks.rows = [{ item: plate, balance: 20 }]
  mocks.orders = { orders: [], ...known }
  mocks.settlements = { settlements: [], ...known }
  mocks.signed = { byDocument: new Map(), ...known }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const render = (): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <Today />
      </MemoryRouter>,
    ),
  )
const group = (label: string) => host.querySelector(`ul[aria-label="${label}"]`)
const links = (label: string) =>
  [...(group(label)?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))

describe('what is waiting', () => {
  it('lists each kind, and opens each thing where it is dealt with', () => {
    mocks.data = {
      items: [plate],
      movements: [batch('B-1', '2026-11'), batch('B-2', '2027-02'), batch('B-3', '2027-05'), lent],
      receipts: [short],
      issueBatches: [],
    }
    mocks.orders = { orders: [order('2026-12-08')], ...known }
    render()
    expect([...host.querySelectorAll('summary')].map((s) => s.textContent)).toEqual([
      'صلاحيات انتهت أو قربت1 عدّى تاريخها2',
      'طلبات اتأخرتأقدمها من 14 يوم1',
      'ناقص من الشركاتأقدمها من 10 أيام1',
      'سلف لسه مفتوحةأقدمها من يومين1',
    ])
    expect(links('صلاحيات انتهت أو قربت')).toEqual(['/items/SCR-01', '/items/SCR-01'])
    expect(links('طلبات اتأخرت')).toEqual(['/reports/reorder#coming'])
    expect(links('سلف لسه مفتوحة')).toEqual(['/loans/ln-a'])
    expect(links('ناقص من الشركات')).toEqual([
      `/reports/missing?name=${encodeURIComponent('شركة الأمل')}`,
    ])
    expect(group('ناقص من الشركات')?.textContent).toContain('الباقي قطعتين')
    expect(host.textContent).not.toContain('مفيش صلاحيات')
  })

  it('leaves out an order younger than two weeks and a shortage that was closed', () => {
    mocks.data = { items: [plate], movements: [], receipts: [short], issueBatches: [] }
    mocks.orders = { orders: [order('2026-12-09')], ...known }
    const closed = {
      id: 's1',
      receiptId: short.id,
      itemCode: 'SCR-01',
      supplier: short.supplier,
      deliveryNo: short.deliveryNo,
      kind: 'credit',
      qty: 2,
      day: '2026-12-20',
      ref: '9',
    }
    mocks.settlements = { settlements: [closed], ...known }
    render()
    expect(host.querySelector('details')).toBeNull()
    expect(host.textContent).toContain('مفيش صلاحيات')
  })

  it('shows five of many, with the count on the way to the rest', () => {
    const batches = [1, 2, 3, 4, 5, 6, 7].map((n) => batch(`B-${n}`, '2027-01'))
    mocks.data = { items: [plate], movements: batches, receipts: [], issueBatches: [] }
    render()
    expect(links('صلاحيات انتهت أو قربت')).toHaveLength(5)
    expect(host.querySelector('details > a')?.textContent).toBe('افتح الصلاحيات (7)')
  })

  it('puts the first to end on top, whether its expiry is a month or a day', () => {
    mocks.data = {
      items: [plate],
      movements: [batch('B-1', '2027-01'), batch('B-2', '2027-01-05')],
      receipts: [],
      issueBatches: [],
    }
    render()
    expect(host.querySelector('summary')?.textContent).toContain('أقربها 05/01/2027')
    expect(group('صلاحيات انتهت أو قربت')?.querySelector('a')?.textContent).toContain('B-2')
  })

  it('points at a loan of which more came back than went', () => {
    const back = { ...lent, id: 'ln-a-B-x-1', qty: 3 }
    mocks.data = { items: [plate], movements: [lent, back], receipts: [], issueBatches: [] }
    render()
    expect(group('سلف لسه مفتوحة')?.textContent).toContain('رجع أكتر من المطلوب')
  })
})

describe('permits with no signed copy', () => {
  const LABEL = 'أذون من غير ورقة موقّعة'
  const posted = (id: string, day: string, over = {}) =>
    receiptDoc({
      id,
      lines: [],
      businessDate: day,
      postedAt: ts(Date.parse(`${day}T09:00:00Z`)),
      ...over,
    })

  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-30T10:00:00Z'))
    mocks.data = {
      items: [plate],
      movements: [],
      receipts: [
        posted('r-late', '2026-12-29'),
        posted('r-first', '2026-12-27'),
        posted('r-old', '2026-12-20'),
        posted('r-gone', '2026-12-28', { status: 'cancelled' }),
        posted('r-draft', '2026-12-28', { status: 'draft' }),
        posted('r-done', '2026-12-28'),
      ],
      issueBatches: [],
    }
    mocks.signed = { byDocument: new Map([['r-done', [{ id: 'p' }]]]), ...known }
  })

  it('are listed, the oldest first, each opening on its signed paper', () => {
    render()
    expect(links(LABEL)).toEqual([
      '/receive/r-first#signed-r-first',
      '/receive/r-late#signed-r-late',
    ])
    expect(host.querySelector('summary')?.textContent).toBe(`${LABEL}أقدمها من 3 أيام2`)
  })

  it('are not guessed before it is known which have one', () => {
    mocks.signed = { byDocument: new Map(), loaded: false, denied: false }
    render()
    expect(group(LABEL)).toBeNull()
    expect(host.textContent).toContain('بنحمّل الورق الموقّع')
    mocks.signed = { byDocument: new Map(), loaded: false, denied: true }
    render()
    expect(host.textContent).not.toContain('الورق الموقّع')
    mocks.data = { items: [plate], movements: [], receipts: [], issueBatches: [] }
    render()
    expect(host.textContent).toContain('ولا سلف مفتوحة.')
  })
})

describe('what is not known yet', () => {
  const waiting = { loaded: false, confirmed: false, denied: false }

  it('is told apart from having no network', () => {
    mocks.data = { items: [plate], movements: [lent], receipts: [], issueBatches: [] }
    mocks.orders = { orders: [], ...waiting }
    mocks.settlements = { settlements: [], ...waiting }
    render()
    // Nothing is short, so there is nothing to wait for but the orders.
    expect(host.querySelectorAll('details')).toHaveLength(1)
    expect(host.textContent).toContain('بنحمّل الطلبات اللي في الطريق…')
    vi.mocked(useOnline).mockReturnValue(false)
    render()
    expect(host.textContent).toContain('لسه ما عرفناش الطلبات اللي في الطريق (محتاج نت)')
    vi.mocked(useOnline).mockReturnValue(true)
  })

  it('is said, and the store is not called clear', () => {
    mocks.data = { items: [plate], movements: [], receipts: [short], issueBatches: [] }
    mocks.orders = { orders: [], ...waiting }
    mocks.settlements = { settlements: [], ...waiting }
    render()
    expect(host.querySelector('details')).toBeNull()
    expect(host.textContent).toContain('الطلبات اللي في الطريق واللي اتقفل من الناقص')
    expect(host.textContent).not.toContain('مفيش صلاحيات')
  })

  it('is nothing when the rules are older than the collections', () => {
    mocks.data = { items: [plate], movements: [], receipts: [short], issueBatches: [] }
    mocks.orders = { orders: [], ...waiting, denied: true }
    mocks.settlements = { settlements: [], ...waiting, denied: true }
    render()
    expect(links('ناقص من الشركات')).toHaveLength(1)
    expect(host.textContent).not.toContain('محتاج نت')
  })
})

it('shows nothing in an empty store', () => {
  mocks.data = { items: [], movements: [], receipts: [], issueBatches: [] }
  render()
  expect(host.textContent).toBe('')
})
