import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Listener } from '../../../src/data/listener'
import { OrdersProvider } from '../../../src/data/OrdersProvider'
import type { Order } from '../../../src/domain/orders'
import Reorder from '../../../src/ui/screens/reports/Reorder'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  download: vi.fn(),
  movements: [] as unknown[],
  rows: [] as unknown[],
  listeners: [] as unknown[],
  save: vi.fn(),
  drop: vi.fn(),
}))
vi.mock('../../../src/ui/screens/exportActions', () => ({ downloadReorder: mocks.download }))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({ movements: mocks.movements }),
}))
vi.mock('../../../src/data/useLedger', () => ({
  useLedger: () => ({ rows: mocks.rows, months: 1 }),
}))
vi.mock('../../../src/data/repos/orders', () => ({
  subscribePastOrders: () => () => undefined,
  subscribeOrders: (listener: unknown) => {
    mocks.listeners.push(listener)
    return () => undefined
  },
  saveOrders: mocks.save,
  deleteOrder: mocks.drop,
}))

const out = (code: string, supplier: string) => ({
  item: item(code, { supplier }),
  balance: 0,
  reorder: 5,
  status: 'نافد',
})
const receipt = mov({
  qty: 2,
  businessDate: '2026-12-21',
  source: { kind: 'receipt', id: 'r1' },
})
const order = (itemCode: string, over: Partial<Order> = {}): Order => ({
  itemCode,
  qty: 3,
  orderedOn: '2026-12-20',
  known: [],
  ...over,
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
  mocks.rows = [out('SCR-01', 'النيل'), out('SCR-02', 'الأمل')]
  mocks.movements = []
  mocks.listeners = []
  mocks.download.mockReset().mockResolvedValue(undefined)
  mocks.save.mockReset().mockResolvedValue(undefined)
  mocks.drop.mockReset().mockResolvedValue(undefined)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const listener = () => mocks.listeners.at(-1) as Listener<Order>
const answer = (rows: readonly Order[], fromCache = false): void =>
  act(() => listener().onData(rows, { pendingCount: 0, fromCache }))
async function mount(query = ''): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/${query}`]}>
        <OrdersProvider>
          <Reorder />
        </OrdersProvider>
      </MemoryRouter>,
    ),
  )
  await flush()
}
const asked = () =>
  [...host.querySelectorAll('[aria-label="كشف الطلبات"] li')].map(
    (li) => li.querySelector('strong')?.textContent,
  )
const coming = () => host.querySelector('ul[aria-label="في الطريق"]')?.textContent ?? ''
const field = (label: string) =>
  document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
const press = (text: string): void => click(buttonByText(document.body, text))

describe('the order list that remembers', () => {
  it('records what was asked for, without what was unticked', async () => {
    await mount()
    answer([])
    press('سجّل اللي اتطلب')
    type(field('الكمية المطلوبة من صنف SCR-01'), '٨')
    act(() => document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]?.click())
    press('سجّل 1 صنف في الطريق')
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
      [{ itemCode: 'SCR-01', qty: 8, orderedOn: '2026-12-22', known: [] }],
      [],
    )
    expect(document.querySelector('input[type=checkbox]')).toBeNull()
  })

  it('sends one company’s order as a message, and none that mixes two', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    await mount()
    answer([])
    press('سجّل اللي اتطلب')
    expect(document.body.textContent).toContain('أكتر من شركة')
    expect(buttonByText(document.body, 'واتساب')).toBeNull()
    act(() => document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]?.click())
    press('واتساب')
    const link = String(opened.mock.calls[0]?.[0])
    expect(link.startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(link)).toContain('(كود \u200eSCR-01\u200e): 5')
    expect(decodeURIComponent(link)).not.toContain('SCR-02')
    expect(mocks.save).not.toHaveBeenCalled()
    opened.mockRestore()
  })

  it('unticks everything at once, for an order of a few', async () => {
    await mount()
    answer([])
    press('سجّل اللي اتطلب')
    press('شيل كل العلامات')
    expect(document.querySelectorAll('input:checked')).toHaveLength(0)
    expect(buttonByText(document.body, 'سجّل 0 صنف')?.disabled).toBe(true)
    press('علّم الكل')
    expect(document.querySelectorAll('input:checked')).toHaveLength(2)
  })

  it('does not record a quantity that makes no sense', async () => {
    await mount()
    answer([])
    press('سجّل اللي اتطلب')
    for (const bad of ['0', '', 'x']) {
      type(field('الكمية المطلوبة من صنف SCR-01'), bad)
      expect(buttonByText(document.body, 'سجّل 2 صنف في الطريق')?.disabled).toBe(true)
      expect(document.body.textContent).toContain('اكتب كمية مظبوطة لـ صنف SCR-01')
    }
  })

  it('takes off what is on the way, and a new order carries on from it and its day', async () => {
    await mount()
    answer([order('SCR-01'), order('SCR-02', { qty: 5 })])
    expect(asked()).toEqual(['2'])
    expect(coming()).toContain('الطلب 3 بتاريخ 20/12/2026 (من يومين)')
    press('سجّل اللي اتطلب')
    press('سجّل 1 صنف في الطريق')
    expect(mocks.save).toHaveBeenCalledWith(
      [{ itemCode: 'SCR-01', qty: 5, orderedOn: '2026-12-20', known: [] }],
      [],
    )
  })

  it('counts a receipt off the order', async () => {
    mocks.movements = [receipt]
    await mount()
    answer([order('SCR-01')])
    expect(coming()).toContain('وصل 2')
    expect(coming()).toContain('لسه جاي1')
  })

  it('takes off a receipt that comes while a sheet is open', async () => {
    await mount()
    answer([order('SCR-01')])
    press('سجّل اللي اتطلب')
    type(field('الكمية المطلوبة من صنف SCR-02'), '1')
    mocks.movements = [receipt]
    answer([order('SCR-01')])
    press('سجّل 2 صنف في الطريق')
    // 1 left of 3, and 2 more: the order holds what came too.
    expect(mocks.save.mock.calls[0]?.[0][0]).toMatchObject({ itemCode: 'SCR-01', qty: 5 })
    mocks.movements = []
    answer([order('SCR-01')])
    press('عدّل')
    expect(field('لسه جاي كام').value).toBe('3')
    mocks.movements = [receipt]
    answer([order('SCR-01')])
    expect(field('لسه جاي كام').value).toBe('1')
  })

  it('corrects an order, or drops it', async () => {
    await mount()
    answer([order('SCR-01')])
    press('عدّل')
    type(field('لسه جاي كام'), '7')
    press('احفظ')
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
      [{ itemCode: 'SCR-01', qty: 7, orderedOn: '2026-12-20', known: [] }],
      [],
    )
    press('عدّل')
    press('مش جاي خلاص، شيله من الطلبات')
    expect(mocks.drop).not.toHaveBeenCalled()
    press('الشركة مش هتجيبه')
    expect(mocks.drop).toHaveBeenLastCalledWith('SCR-01', {
      ...order('SCR-01'),
      id: 'SCR-01_2026-12-20',
      closedOn: '2026-12-22',
      gaveUp: true,
    })
    press('عدّل')
    press('مش جاي خلاص، شيله من الطلبات')
    press('كان متسجّل بالغلط')
    expect(mocks.drop).toHaveBeenLastCalledWith('SCR-01', undefined)
  })

  it('puts away an order that came whole when the item is asked for again', async () => {
    mocks.movements = [{ ...receipt, qty: 3 }]
    await mount()
    answer([order('SCR-01')])
    press('سجّل اللي اتطلب')
    act(() => document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]?.click())
    press('سجّل 1 صنف في الطريق')
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
      [{ itemCode: 'SCR-01', qty: 5, orderedOn: '2026-12-22', known: [] }],
      [{ ...order('SCR-01'), id: 'SCR-01_2026-12-20', closedOn: '2026-12-22', gaveUp: false }],
    )
  })

  it('compares what the companies ask while the order is prepared', async () => {
    const bought = (id: string, supplier: string, priceMinor: number, day: string) =>
      mov({ supplier, priceMinor, businessDate: day, source: { kind: 'receipt', id } })
    mocks.movements = [
      bought('r1', 'النيل', 12_550, '2026-11-03'),
      bought('r2', 'الأمل', 11_000, '2026-10-01'),
    ]
    await mount()
    answer([order('SCR-01', { qty: 5, orderedOn: '2026-11-01' })])
    const hint = 'أرخص عند الأمل: 110.00 ج يوم 01/10/2026'
    expect(host.querySelector('[aria-label="كشف الطلبات"] li')?.textContent).toContain(hint)
    press('سجّل اللي اتطلب')
    const list = document.querySelector('ul[aria-label="سعر صنف SCR-01 عند كل شركة"]')
    expect([...(list?.children ?? [])].map((li) => li.textContent)).toEqual([
      'الأمل الأرخص110.00آخر سعر يوم 01/10/2026',
      'النيل 125.50آخر سعر يوم 03/11/2026 · بتوصّل عادةً في يومين',
    ])
    expect(document.querySelector('ul[aria-label="سعر صنف SCR-02 عند كل شركة"]')).toBeNull()
  })

  it('does not name the item’s own company as the cheaper one', async () => {
    const bought = (id: string, supplier: string, priceMinor: number) =>
      mov({ supplier, priceMinor, source: { kind: 'receipt', id } })
    mocks.movements = [bought('r1', 'النيل', 10_000), bought('r2', 'الأمل', 13_000)]
    await mount()
    answer([])
    expect(host.textContent).not.toContain('أرخص عند')
  })

  it('shows one company at a time', async () => {
    await mount('?company=النيل')
    answer([order('SCR-02')])
    expect(asked()).toEqual(['5'])
    expect(coming()).toBe('')
    expect(host.textContent).toContain('· النيل')
  })

  it('offers the one company there is when other items name none', async () => {
    mocks.rows = [out('SCR-01', 'النيل'), out('SCR-02', '')]
    await mount('?company=النيل')
    answer([])
    expect(asked()).toEqual(['5'])
    expect(host.querySelectorAll('select')).toHaveLength(2)
  })

  it('says when the orders are not known yet, and does not record over them', async () => {
    await mount()
    answer([], true)
    expect(host.textContent).toContain('لسه ما اتحمّلتش')
    expect(buttonByText(host, 'سجّل اللي اتطلب')).toBeNull()
    expect(buttonByText(host, 'نزّل إكسيل')).toBeNull()
  })

  it('still lists what to ask for where the rules refuse orders, and listens again later', async () => {
    await mount()
    act(() => listener().onError({ kind: 'denied', message: 'no' }))
    expect(host.textContent).toContain('هيشتغل بعد نشر')
    expect(asked()).toEqual(['5', '5'])
    const before = mocks.listeners.length
    act(() => void window.dispatchEvent(new Event('focus')))
    expect(mocks.listeners).toHaveLength(before + 1)
    answer([order('SCR-01')])
    expect(host.textContent).not.toContain('هيشتغل بعد نشر')
    expect(coming()).toContain('SCR-01')
  })
})

describe('a budget', () => {
  // 5 of each are needed, at 100 and 300 pounds.
  beforeEach(() => {
    const priced = (code: string, supplier: string, priceMinor: number) => ({
      ...out(code, supplier),
      item: item(code, { supplier, priceMinor }),
    })
    mocks.rows = [priced('SCR-01', 'النيل', 10_000), priced('SCR-02', 'الأمل', 30_000)]
  })
  const budget = () =>
    [...host.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('الميزانية'))!
      .querySelector('input')!
  const choose = async (company: string): Promise<void> => {
    const select = [...host.querySelectorAll('select')].at(-1)!
    await act(async () => {
      select.value = company
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  const totals = () =>
    [...host.querySelectorAll('[aria-label="ملخص الميزانية"] dd')].map((d) => d.textContent)

  it('picks what the money covers, and says what it does not reach', async () => {
    await mount()
    answer([])
    expect(totals()).toEqual([])
    type(budget(), '١٠٠٠')
    // Turn about: 100 + 300 twice, then 100s for what is left.
    expect(asked()).toEqual(['4', '2'])
    expect(totals()).toEqual(['1,000.00', '1,000.00', '0.00', '1,000.00'])
    type(budget(), '200')
    expect(asked()).toEqual(['2'])
    expect(host.querySelector('[aria-label="الميزانية ما وصلتلوش"]')?.textContent).toContain(
      'SCR-02',
    )
    type(budget(), '50')
    expect(host.textContent).toContain('مفيهاش ولا قطعة')
    type(budget(), '')
    expect(asked()).toEqual(['5', '5'])
  })

  it('goes on without one when what is typed is no number', async () => {
    await mount()
    answer([])
    type(budget(), '12,5')
    expect(asked()).toEqual(['5', '5'])
    expect(host.textContent).toContain('اكتب الميزانية رقم بس')
    expect(budget().getAttribute('aria-invalid')).toBe('true')
  })

  it('shows one company its part of the plan, and keeps the money off its paper', async () => {
    await mount('?budget=1000&company=الأمل')
    answer([])
    expect(asked()).toEqual(['2'])
    expect(totals()).toEqual(['1,000.00', '1,000.00', '0.00', '600.00'])
    expect(host.querySelector('dl')?.className).not.toContain('keep')
    expect(host.querySelector('header')?.textContent).not.toContain('1,000')
    expect(host.querySelector('thead')?.textContent).not.toContain('المحتاج')
    // Hidden on paper, and passed over when the signatures are kept with the last lines.
    type(budget(), '100')
    const left = host.querySelector('section[aria-labelledby="budget-left"]')
    expect(left?.hasAttribute('data-screen-only')).toBe(true)
    const said = [...host.querySelectorAll('p')].find((p) => p.textContent?.includes('ولا قطعة'))
    expect(said?.className).toContain('screenOnly')
    expect(buttonByText(host, 'اطبع')?.disabled).toBe(true)
  })

  it('keeps the budget out of the file of one company', async () => {
    await mount('?budget=1000&company=الأمل')
    answer([])
    press('نزّل إكسيل')
    await flush()
    expect(mocks.download.mock.calls[0]?.[0]).not.toHaveProperty('plan')
    expect(mocks.download.mock.calls[0]?.[0]).toMatchObject({ cover: '' })
    await choose('')
    press('نزّل إكسيل')
    await flush()
    expect(mocks.download.mock.calls[1]?.[0]).toMatchObject({ plan: { budgetMinor: 100_000 } })
  })

  it('gives back what is undone of an order, never more than the budget was', async () => {
    await mount('?budget=1000&company=النيل')
    answer([])
    press('سجّل اللي اتطلب')
    type(field('الكمية المطلوبة من صنف SCR-01'), '12')
    press('سجّل 1 صنف في الطريق')
    expect(budget().value).toBe('0')
    answer([order('SCR-01', { qty: 12, orderedOn: '2026-12-22' })])
    press('عدّل')
    type(field('لسه جاي كام'), '4')
    press('احفظ')
    expect(budget().value).toBe('600')
    answer([order('SCR-01', { qty: 4, orderedOn: '2026-12-22' })])
    // Dearer by now: what was taken for it comes back, not what it costs today.
    const dearer = item('SCR-01', { supplier: 'النيل', priceMinor: 20_000 })
    mocks.rows = [{ ...out('SCR-01', 'النيل'), item: dearer }]
    answer([order('SCR-01', { qty: 4, orderedOn: '2026-12-22' })])
    press('عدّل')
    press('مش جاي خلاص، شيله من الطلبات')
    press('كان متسجّل بالغلط')
    expect(budget().value).toBe('1000')
    expect(host.textContent).not.toContain('واتخصم من الميزانية')
  })

  it('stays on a company whose last item left the list, and off the store’s own paper', async () => {
    mocks.rows = mocks.rows.slice(0, 1)
    await mount('?budget=1000&company=الأمل')
    answer([])
    expect(asked()).toEqual([])
    expect(host.querySelector('dl')?.className).not.toContain('keep')
    expect(buttonByText(host, 'اطبع')?.disabled).toBe(true)
    expect([...host.querySelectorAll('select')].at(-1)?.value).toBe('الأمل')
  })

  it('takes pieces added to an older order off the money', async () => {
    await mount('?budget=1000')
    answer([order('SCR-01')])
    press('عدّل')
    type(field('لسه جاي كام'), '5')
    press('احفظ')
    expect(budget().value).toBe('800')
  })

  it('leaves the money alone when an order from before is dropped', async () => {
    await mount('?budget=1000')
    answer([order('SCR-01')])
    press('عدّل')
    press('مش جاي خلاص، شيله من الطلبات')
    press('كان متسجّل بالغلط')
    expect(budget().value).toBe('1000')
  })

  it('takes a recorded order off the money, so the rest is planned the same', async () => {
    await mount('?budget=1000&company=النيل')
    answer([])
    press('سجّل اللي اتطلب')
    press('سجّل 1 صنف في الطريق')
    expect(mocks.save.mock.calls[0]?.[0][0]).toMatchObject({ itemCode: 'SCR-01', qty: 4 })
    expect(budget().value).toBe('600')
    expect(host.textContent).toContain('اللي اتسجّل قيمته 400.00')
    answer([order('SCR-01', { qty: 4, orderedOn: '2026-12-22' })])
    await choose('')
    expect(asked()).toEqual(['2'])
  })
})

it('opens at what is on the way when home sends here for a late order', async () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  await mount('#coming')
  expect(scroll).not.toHaveBeenCalled()
  answer([order('SCR-01')])
  expect(scroll).toHaveBeenCalledOnce()
})
