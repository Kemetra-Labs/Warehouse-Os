import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RepeatedShortages from '../../../src/ui/screens/reports/RepeatedShortages'
import { CountJournal, twice } from '../../helpers/countJournal'
import { flush } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ data: {} as object }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
  mocks.data = twice().data()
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
      <MemoryRouter initialEntries={[`/reports/repeated${query}`]}>
        <RepeatedShortages />
      </MemoryRouter>,
    ),
  )
  await flush()
}
const cells = (selector: string): (string | null)[] =>
  [...host.querySelectorAll(selector)].map((td) => td.textContent)

describe('the repeated shortages report', () => {
  it('lists the item, how often it was short, and what went out in between', async () => {
    await mount()
    expect(cells('tbody td').slice(2)).toEqual([
      'A',
      'صنف A',
      '30',
      '2 من 2',
      '5',
      '9',
      '5.00',
      'ما لقيناش تفسير في الدفتر',
    ])
    const link = host.querySelector('li a')
    expect(link?.textContent).toContain('طلع ناقص في 2 من 2')
    expect(link?.getAttribute('href')).toBe('/reports/repeated?item=A')
  })

  it('keeps the period when an item is opened, and looks no further back than asked', async () => {
    await mount('?months=0')
    expect(host.querySelector('li a')?.getAttribute('href')).toBe(
      '/reports/repeated?months=0&item=A',
    )
    const select = host.querySelector('select')!
    await act(async () => {
      select.value = '6'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.textContent).toContain('مفيش صنف طلع ناقص في جردين')
    expect(host.querySelector('button')?.disabled).toBe(true)
  })

  it('opens an item: each count, the issues before it, and where to look', async () => {
    await mount('?item=A')
    expect(host.querySelector('h1')?.textContent).toBe('تفاصيل عجز صنف')
    expect(cells('[data-testid="counts"] tbody tr:last-child td')).toEqual([
      '01/06/2026',
      '12',
      '10',
      '0',
      '4',
      '0',
      '18',
      '16',
      '2',
      'فرق جرد',
      'ما لقيناش تفسير في الدفتر',
    ])
    const issues = host.querySelector('[data-testid="issues"] tbody tr:last-child')
    expect(issues?.textContent).toContain('أحمد')
    expect(issues?.querySelector('a')?.getAttribute('href')).toBe('/issue/i1')
  })

  it('says it in words when nothing was issued, and names the size that was over', async () => {
    mocks.data = new CountJournal()
      .receive('01-10', 20)
      .receive('01-11', 20, 'B')
      .count('c1', '03-01', { A: 17, B: 23 })
      .count('c2', '06-01', { A: 15, B: 23 })
      .data()
    await mount('?item=A')
    expect(host.textContent).toContain('ما اتصرفش منه حاجة بين الجردين')
    expect(host.textContent).toMatch(/صنف B \u200E40\u200E طلع زيادة بنفس العدد/)
    expect(host.querySelector('[data-testid="issues"]')).toBeNull()
  })

  it('says when the item asked for is not one of them', async () => {
    await mount('?item=B')
    expect(host.textContent).toContain('ما طلعش ناقص في جردين')
  })
})
