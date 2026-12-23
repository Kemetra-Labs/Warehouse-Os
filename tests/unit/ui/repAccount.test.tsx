import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RepAccount from '../../../src/ui/screens/reports/RepAccount'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { issueDoc, issueMovements, item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  const mine = issueDoc({ rep: 'أحمد' })
  const same = issueDoc({ id: 'b2', number: 15, rep: 'احمد' })
  const hers = issueDoc({ id: 'b3', number: 16, rep: 'منى', businessDate: '2026-09-01' })
  const batches = [mine, same, { ...mine, id: 'b4', number: 13 }, hers]
  mocks.data = {
    items: [item('SCR-01', { size: '3.5' }), item('SCR-02')],
    issueBatches: batches,
    movements: [
      ...batches.flatMap(issueMovements),
      mov({ id: 'ret-b1-L1-0-2', type: 'مرتجع', qty: 2, source: { kind: 'manual', id: 'b1' } }),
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
const PERIOD = 'from=2026-10-01&to=2026-10-31'
async function mount(query: string): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/?${query}`]}>
        <RepAccount />
      </MemoryRouter>,
    ),
  )
  await flush()
}
const cells = (row: string): (string | null)[] =>
  [...host.querySelectorAll(`${row} td`)].map((td) => td.textContent)

describe('the representative statement', () => {
  it('lists everyone of the period, and offers everyone ever issued to', async () => {
    await mount(PERIOD)
    expect(cells('tbody tr')).toEqual([
      '1',
      'أحمد',
      'دفعات: 3 · مكتوب كمان: احمد',
      '21',
      '2',
      '19',
      '1,729.50',
      '251.00',
      '1,478.50',
    ])
    expect(cells('tfoot tr')).toEqual(['21', '2', '19', '1,729.50', '251.00', '1,478.50'])
    expect(host.querySelector('dl')?.textContent).toContain('1,478.50')
    expect(host.querySelector('footer')?.textContent).not.toContain('المندوب')
    expect([...host.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'كل المناديب',
      'أحمد',
      'منى',
    ])
  })

  it('opens one from the list: batches, items, other spellings, and a place to sign', async () => {
    await mount(PERIOD)
    await act(async () => host.querySelector<HTMLAnchorElement>('tbody a')?.click())
    expect(host.textContent).toContain('الاسم مكتوب كمان: احمد')
    const [batches, items] = host.querySelectorAll('table')
    expect(batches?.querySelectorAll('tbody tr')).toHaveLength(3)
    expect(items?.querySelector('tbody tr')?.textContent).toContain('SCR-02')
    expect(host.querySelector('footer')?.textContent).toContain('المندوب')
    expect(items?.textContent).toContain('3.5')
    expect(host.querySelector('select')?.value).toBe('أحمد')
  })

  it('offers this month, the last and three months, and the two days for any other', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-12T09:00:00Z') })
    try {
      await mount('')
      const pressed = (): string[] =>
        [...host.querySelectorAll('[aria-label="المدة"] button[aria-pressed="true"]')].map(
          (b) => b.textContent ?? '',
        )
      expect(pressed()).toEqual(['الشهر ده'])
      expect(host.querySelector('input[type="date"]')).toBeNull()
      click(buttonByText(host, 'اللي فات'))
      expect(pressed()).toEqual(['اللي فات'])
      expect(host.textContent).toContain('من 01/09/2026 لحد 30/09/2026')
      click(buttonByText(host, '3 شهور'))
      expect(host.textContent).toContain('من 01/08/2026 لحد 12/10/2026')
      click(buttonByText(host, 'أيام تانية'))
      expect(pressed()).toEqual(['أيام تانية'])
      expect(host.querySelectorAll('input[type="date"]')).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('folds how the figures are counted until asked, and keeps it for the paper', async () => {
    await mount(PERIOD)
    const ask = buttonByText(host, '؟الأرقام دي محسوبة إزاي؟')
    const text = document.getElementById(ask?.getAttribute('aria-controls') ?? '')
    expect(ask?.getAttribute('aria-expanded')).toBe('false')
    expect(text?.getAttribute('data-folded')).toBe('true')
    expect(text?.className).toContain('keep')
    click(ask)
    expect(ask?.getAttribute('aria-expanded')).toBe('true')
    expect(text?.getAttribute('data-folded')).toBeNull()
  })

  it('keeps the name and the other day while a day is typed, even half a year', async () => {
    await mount(`name=منى&${PERIOD}`)
    const [from, to] = host.querySelectorAll<HTMLInputElement>('input[type="date"]')
    type(to ?? null, '0002-10-31')
    expect(from?.value).toBe('2026-10-01')
    expect(host.textContent).toContain('السنة ناقصة')
    type(to ?? null, '2026-10-20')
    expect(host.textContent).not.toContain('السنة ناقصة')
    type(from ?? null, '2026-09-01')
    expect(host.textContent).toContain('منى · من 01/09/2026 لحد 20/10/2026')
    expect(host.textContent).toContain('دفعة 16')
  })

  it('warns, on paper too, of a return recorded twice and of older batches', async () => {
    const twice = mov({
      id: 'ret-b1-L1-1-2',
      type: 'مرتجع',
      qty: 2,
      source: { kind: 'manual', id: 'b1' },
    })
    mocks.data.movements = [...(mocks.data.movements as unknown[]), twice]
    await mount(PERIOD)
    const warning = [...host.querySelectorAll('p')].find((p) => p.textContent?.includes('زيادة 1'))
    expect(warning?.className).toContain('keep')
    expect(warning?.querySelector('a')?.getAttribute('href')).toBe('/issue/b1')
    await act(async () => root.render(null))
    await mount('name=أحمد&from=2026-10-12&to=2026-10-12')
    expect(host.textContent).not.toContain('من دفعات قبلها')
    await act(async () => root.render(null))
    mocks.data.movements = (mocks.data.movements as { businessDate: string }[]).map((m) => ({
      ...m,
      businessDate: '2026-10-15',
    }))
    await mount('name=أحمد&from=2026-10-13&to=2026-10-31')
    expect(host.textContent).toContain('ورجّع في المدة دي 4 من دفعات قبلها')
    expect(host.querySelector('dl')?.textContent).toBe(
      'قطع خدها0رجّع منها0الصافي0قيمة الصافي (ج)0.00',
    )
    expect(host.textContent).toContain('زيادة 1')
  })

  it('opens a name with signs in it', async () => {
    const odd = issueDoc({ rep: 'A&B + #1 50%' })
    mocks.data = { ...mocks.data, issueBatches: [odd], movements: issueMovements(odd) }
    await mount(PERIOD)
    await act(async () => host.querySelector<HTMLAnchorElement>('tbody a')?.click())
    expect(host.querySelector('select')?.value).toBe('A&B + #1 50%')
    expect(host.querySelectorAll('table')).toHaveLength(2)
  })

  it('keeps the chosen name in a period with nothing, and reads dates turned round', async () => {
    await mount(`name=منى&${PERIOD}`)
    expect(host.textContent).toContain('لـمنى في المدة دي')
    expect(host.querySelector('select')?.value).toBe('منى')
    expect(host.querySelector('button')?.disabled).toBe(true)
    await act(async () => root.render(null))
    await mount('name=منى&from=2026-10-31&to=2026-09-01')
    expect(host.textContent).toContain('دفعة 16')
  })
})
