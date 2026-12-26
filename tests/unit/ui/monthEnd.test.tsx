import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import MonthEnd from '../../../src/ui/screens/reports/MonthEnd'
import { flush } from '../../helpers/dom'
import { item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  waiting: [] as { status: string }[],
}))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let host: HTMLDivElement
let root: Root

const outbox = {
  list: () => Promise.resolve(mocks.waiting),
  subscribe: () => () => undefined,
}
const items = [item('SCR-01', { size: '3.5' }), item('SCR-02')]
const count = {
  id: 'c1',
  status: 'posted',
  businessDate: '2026-10-20',
  scope: '',
  lines: [{ itemCode: 'SCR-01', countedQty: 7, bookQty: 8, priceMinor: 1_000, reason: 'تالف' }],
  postedAt: ts(Date.UTC(2026, 9, 20, 10)),
  cancelledAt: null,
  cancelReason: null,
}
const loan = (id: string, qty: number) =>
  mov({
    id: `${id}-L1`,
    type: 'تسوية',
    qty,
    docNumber: '3',
    supplier: 'مستشفى النور',
    source: { kind: 'manual', id },
  })

beforeEach(() => {
  mocks.data = {
    outbox,
    serverConfirmed: true,
    stale: false,
    items,
    stored: { items },
    receipts: [receiptDoc()],
    issueBatches: [],
    counts: [count],
    movements: [mov({ qty: 9 }), loan('ln-x', -4), loan('lb-y', 2)],
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  mocks.waiting = []
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

async function mount(query = 'month=2026-10'): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/?${query}`]}>
        <MonthEnd />
      </MemoryRouter>,
    ),
  )
  await flush()
}
const papers = (): HTMLElement[] => [
  ...host.querySelectorAll<HTMLElement>('[data-testid="report-paper"]'),
]
const button = (): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === 'اطبع الملف كله')

it('prints every paper of the month from one button, each with its signatures', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
  await mount()
  act(() => button()?.click())
  expect(print).toHaveBeenCalledOnce()
  expect(papers().map((p) => p.querySelector('h2')?.textContent)).toEqual([
    'كشف الحركة الشهري',
    'محضر جرد',
    'السلف المفتوحة مع المستشفيات',
    'الناقص من الشركات',
  ])
  for (const p of papers()) {
    expect(p.querySelector('footer')?.textContent).toContain('أمين المخزن')
    expect(p.querySelector('footer')?.hasAttribute('data-tail')).toBe(true)
  }
})

it('lists a paper the month had none of, and does not print it', async () => {
  await mount()
  const rows = [...host.querySelectorAll('table[aria-label="محتويات الملف"] tbody tr')]
  const shortages = rows.find((r) => r.textContent?.includes('العجز والبدائل'))
  expect(shortages?.textContent).toContain('مفيش في الشهر ده')
  expect(host.textContent).not.toContain('بسبب نقص')
})

it('never adds what we lent to what we borrowed', async () => {
  await mount()
  const totals = [...host.querySelectorAll('table[aria-label="السلف المفتوحة"] tfoot tr')]
  expect(totals.map((t) => t.querySelector('td')?.textContent)).toEqual(['4', '2'])
})

it('says how much came back on a loan that was cancelled, with no empty table', async () => {
  const given = loan('ln-x', -4)
  const paid = mov({ ...given, id: 'ln-x-B-p-1', qty: 4 })
  const undone = mov({ ...given, id: 'rev-ln-x-L1', qty: 4, reverses: given.id })
  mocks.data = { ...mocks.data, movements: [given, paid, undone] }
  await mount()
  const paper = papers().find((p) => p.textContent?.includes('السلف المفتوحة'))
  expect(paper?.textContent).toContain('4 قطع في إذن 3 (مستشفى النور)')
  expect(paper?.querySelector('table')).toBeNull()
})

it('says on the paper that what the companies closed is not known yet', async () => {
  await mount()
  expect(papers().at(-1)?.textContent).toContain('لسه ما عرفناش اللي اتقفل قبل كده')
})

it('has nothing to print of an empty store', async () => {
  mocks.data = {
    outbox,
    serverConfirmed: true,
    stale: false,
    ...mocks.data,
    items: [],
    stored: { items: [] },
    receipts: [],
    counts: [],
    movements: [],
  }
  await mount()
  expect(papers()).toEqual([])
  expect(button()?.disabled).toBe(true)
})

it('says on the screen and on every paper that a document has not been sent yet', async () => {
  const doubt = () => host.querySelector('[data-testid="report-doubt"]')
  await mount()
  expect(doubt()).toBeNull()
  act(() => root.unmount())
  root = createRoot(host)
  mocks.waiting = [{ status: 'pending' }]
  await mount()
  expect(doubt()?.textContent).toContain('ما وصلتش للسيرفر')
  const feet = [...host.querySelectorAll('footer')]
  expect(feet.length).toBeGreaterThan(1)
  for (const foot of feet) expect(foot.textContent).toContain('قبل ما كل المستندات')
  act(() => root.unmount())
  root = createRoot(host)
  mocks.data = { ...mocks.data, serverConfirmed: false }
  await mount()
  expect(doubt()?.textContent).toContain('مش متأكدين')
  expect(
    [...host.querySelectorAll('button')].some(
      (b) => b.textContent?.includes('اطبع') && !b.disabled,
    ),
  ).toBe(true)
})
