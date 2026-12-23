import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PricePoint } from '../../../src/domain/prices'
import { PriceTrail } from '../../../src/ui/screens/PriceTrail'
import Prices from '../../../src/ui/screens/reports/Prices'
import { flush } from '../../helpers/dom'
import { item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ movements: [] as unknown[], items: [] as unknown[] }))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({
    receipts: [],
    movements: mocks.movements,
    stored: { items: mocks.items },
  }),
}))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})
async function mount(node: ReactElement, query = ''): Promise<void> {
  await act(async () =>
    root.render(<MemoryRouter initialEntries={[`/${query}`]}>{node}</MemoryRouter>),
  )
  await flush()
}

it('lists what costs something else, for the period asked for', async () => {
  mocks.items = [item('SCR-01', { priceMinor: 1000 })]
  mocks.movements = [
    mov({
      businessDate: '2026-08-01',
      priceMinor: 1250,
      supplier: 'النيل',
      source: { kind: 'receipt', id: 'r1' },
    }),
  ]
  await mount(<Prices />)
  const cells = [...host.querySelectorAll('tbody td')].map((td) => td.textContent)
  expect(cells.slice(5)).toEqual(['10.00', '12.50', 'زاد 2.50', '25%', '01/08/2026', 'النيل', '1'])
  expect(host.querySelector('li')?.textContent).toContain('زاد 2.50 (25%)')
  const select = host.querySelector('select')!
  await act(async () => {
    select.value = '3'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(host.textContent).toContain('مفيش صنف سعره دلوقتي غير')
})

const point = (n: number, over: Partial<PricePoint> = {}): PricePoint => ({
  priceMinor: n * 100,
  day: `2026-0${n}-01`,
  how: 'receipt',
  supplier: 'النيل',
  receiptId: `r${n}`,
  ...over,
})

it('shows the newest price first, with what changed and where, and folds the old ones', async () => {
  const start = point(1, { day: null, how: 'start', supplier: '', receiptId: null })
  await mount(
    <PriceTrail
      trail={[
        start,
        point(2),
        point(3),
        point(4),
        point(5),
        point(3, { day: '2026-06-01', how: 'manual', supplier: '', receiptId: null }),
      ]}
    />,
  )
  const rows = [...host.querySelectorAll('li')].map((li) => li.textContent)
  expect(rows[0]).toBe('3.00نزل 2.00 (40%)01/06/2026 · اتكتب بالإيد')
  expect(rows[1]).toBe('5.00زاد 1.00 (25%)01/05/2026 · النيل · الاستلام')
  expect(rows.at(-1)).toBe('1.00السعر القديم')
  expect(host.querySelector('details')?.querySelectorAll('li')).toHaveLength(2)
  expect(host.textContent).toContain('آخر واحد بس')
})

it('says so when the price never changed', async () => {
  const start = point(1, { day: null, how: 'start', supplier: '', receiptId: null })
  for (const trail of [[], [start]]) {
    await mount(<PriceTrail trail={trail} />)
    expect(host.textContent).toContain('ما اتغيرش')
  }
})

it('does not say so of a change whose old price is not known', async () => {
  await mount(<PriceTrail trail={[point(1, { how: 'manual', receiptId: null })]} />)
  expect(host.textContent).not.toContain('ما اتغيرش')
  expect(host.textContent).toContain('01/01/2026 · اتكتب بالإيد')
  expect(host.textContent).toContain('السعر قبل كده مش معروف')
})
