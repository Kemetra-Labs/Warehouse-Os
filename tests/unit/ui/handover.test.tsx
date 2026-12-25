import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Handover from '../../../src/ui/screens/reports/Handover'
import { syncStore } from '../../../src/data/sync'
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
const items = [item('SCR-01', { size: '3.5' }), item('SCR-02', { priceMinor: 0 })]
const count = {
  id: 'c1',
  status: 'posted',
  businessDate: '2026-10-20',
  scope: '',
  lines: [
    { itemCode: 'SCR-01', countedQty: 7, bookQty: 8, priceMinor: 1_000, reason: 'تالف' },
    { itemCode: 'SCR-02', countedQty: 5, bookQty: 3, priceMinor: 500, reason: 'فرق جرد' },
  ],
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

async function mount(query = 'day=2026-10-25'): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/?${query}`]}>
        <Handover />
      </MemoryRouter>,
    ),
  )
  await flush()
}
const papers = (): HTMLElement[] => [
  ...host.querySelectorAll<HTMLElement>('[data-testid="report-paper"]'),
]
const roles = (el: Element | null | undefined): (string | null)[] =>
  [...(el?.querySelectorAll('footer b') ?? [])].map((b) => b.textContent)
const summary = (): (string | null)[][] =>
  [...host.querySelectorAll('table[aria-label="ملخص العهدة"] tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].slice(1).map((td) => td.textContent),
  )
function type(label: string, value: string): void {
  const input = [...host.querySelectorAll('label')]
    .find((l) => l.textContent?.includes(label))
    ?.querySelector('input')
  if (!input) throw new Error(`no field ${label}`)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('prints the whole file from one button, every paper signed by both sides', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
  await mount()
  act(() =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'اطبع المحضر كله')?.click(),
  )
  expect(print).toHaveBeenCalledOnce()
  expect(papers().map((p) => p.querySelector('h2')?.textContent)).toEqual([
    'أرصدة العهدة وقيمتها',
    'فروق الجرد',
    'السلف المفتوحة مع المستشفيات',
    'الناقص من الشركات',
  ])
  const both = ['المسلّم (أمين المخزن)', 'المستلم', 'المراجع', 'مدير المستشفى']
  expect(roles(host.querySelector('[data-report]'))).toEqual(both)
  for (const p of papers()) expect(roles(p)).toEqual(both)
})

it('says what each part is worth, and adds none of them together', async () => {
  await mount()
  expect(summary()).toEqual([
    ['الأرصدة في المخزن', 'صنف واحد برصيد', '878.50'],
    ['عجز في الجرد', 'قطعة واحدة', '10.00'],
    ['زيادة في الجرد', 'قطعتين', '10.00'],
    ['سلف لينا عند مستشفيات', 'عدد الأذون 1 · 4 قطع', '502.00'],
    ['سلف علينا لمستشفيات', 'عدد الأذون 1 · قطعتين', '251.00'],
    ['الناقص المستحق على الشركات', 'قطعتين', '251.00'],
  ])
})

it('writes the names that were typed in the text and beside the signatures', async () => {
  await mount()
  type('اسم أمين المخزن', 'أحمد علي')
  type('اسم المستلم', 'منى حسن')
  const first = host.querySelector('[data-report]')
  expect(first?.querySelector('p[data-tail]')?.textContent).toContain(
    'سلّم أحمد علي العهدة المكتوبة في الورق المرفق إلى منى حسن',
  )
  expect(first?.querySelector('footer')?.textContent).toContain('الاسم: منى حسن')
  expect(papers()[0]?.querySelector('footer')?.textContent).toContain('الاسم: أحمد علي')
})

it('is signed by the committee when one comes to count', async () => {
  await mount('day=2026-10-25&reason=committee')
  expect(roles(papers()[0])).toEqual([
    'أمين المخزن',
    'رئيس اللجنة',
    'عضو اللجنة الأول',
    'عضو اللجنة التاني',
    'مدير المستشفى',
  ])
  expect(host.querySelector('p[data-tail]')?.textContent).toContain('راجعت اللجنة برئاسة')
})

it('warns on the paper of what is below zero, unpriced or not counted', async () => {
  mocks.data = {
    outbox,
    serverConfirmed: true,
    stale: false,
    ...mocks.data,
    counts: [],
    movements: [mov({ type: 'صرف', qty: 2 }), mov({ itemCode: 'SCR-02', qty: 1 })],
  }
  await mount()
  const kept = [...host.querySelectorAll('p[class*="notice"][class*="keep"]')]
    .map((p) => p.textContent)
    .join('\n')
  expect(kept).toContain('رصيد بالسالب في صنف واحد')
  expect(kept).toContain('سعرها صفر')
  expect(kept).toContain('مفيش جرد للمخزن كله متسجّل')
})

it('warns on the first page of a delivery posted twice, though nothing was short', async () => {
  const lines = receiptDoc().lines.slice(1)
  mocks.data = {
    outbox,
    serverConfirmed: true,
    stale: false,
    ...mocks.data,
    receipts: [receiptDoc({ lines }), receiptDoc({ id: 'r2', lines })],
  }
  await mount()
  const first = host.querySelector('[data-report]')
  expect(first?.querySelector('p[class*="keep"][class*="notice"]')?.textContent).toContain(
    'فالرصيد وقيمته والناقص ممكن يكونوا محسوبين مرتين (إذن D-77/2)',
  )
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
  const button = [...host.querySelectorAll('button')].find(
    (b) => b.textContent === 'اطبع المحضر كله',
  )
  expect(button?.disabled).toBe(true)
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
  mocks.waiting = [{ status: 'failed' }]
  await mount()
  // It does not go by itself: waiting is no advice.
  expect(doubt()?.textContent).toContain('راجعه الأول')
  act(() => root.unmount())
  root = createRoot(host)
  mocks.waiting = []
  mocks.data = {
    ...mocks.data,
    outbox: { ...outbox, list: () => Promise.reject(new Error('blocked')) },
  }
  await mount()
  expect(doubt()?.textContent).toContain('مش قادرين نعرف')
  act(() => root.unmount())
  root = createRoot(host)
  mocks.data = { ...mocks.data, outbox }
  syncStore.reportPending('itemEdits', 1)
  await mount()
  expect(doubt()?.textContent).toContain('تعديلات')
  act(() => syncStore.reportPending('itemEdits', 0))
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
