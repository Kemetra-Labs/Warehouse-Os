import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Stagnant from '../../../src/ui/screens/reports/Stagnant'
import { flush } from '../../helpers/dom'
import { item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ movements: [] as unknown[], rows: [] as unknown[] }))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({ movements: mocks.movements }),
}))
vi.mock('../../../src/data/useLedger', () => ({ useLedger: () => ({ rows: mocks.rows }) }))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
  mocks.rows = [{ item: item('SCR-01'), balance: 4 }]
  mocks.movements = [mov({ businessDate: '2026-08-01' })]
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
        <Stagnant />
      </MemoryRouter>,
    ),
  )
  await flush()
}

describe('the stagnant items report', () => {
  it('says when the journal is too young to tell, then lists for a shorter wait', async () => {
    await mount('?months=6')
    expect(host.textContent).toContain('بتبدأ من 01/08/2026')
    expect(host.querySelector('button')?.disabled).toBe(true)
    const select = host.querySelector('select')!
    await act(async () => {
      select.value = '3'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const cells = [...host.querySelectorAll('tbody td')].map((td) => td.textContent)
    expect(cells.slice(5)).toEqual(['مورد', '01/08/2026', 'مفيش', '4 شهور', '4', '502.00'])
    expect(host.querySelector('li')?.textContent).toContain('مفيش صرف مسجّل')
    expect(host.querySelector('li')?.textContent).toContain('آخر استلام 01/08/2026 · مورد')
    expect([...host.querySelectorAll('tfoot td')].map((td) => td.textContent)).toEqual([
      '4',
      '502.00',
    ])
  })

  it('starts with a wait the journal can answer, and says when it can only say at least', async () => {
    const source = { kind: 'import', id: null } as const
    mocks.movements = [mov({ businessDate: '2026-08-01', note: 'رصيد افتتاحي', source })]
    await mount()
    expect(host.querySelector('select')?.value).toBe('3')
    expect(host.querySelector('tbody')?.textContent).toContain('4 شهور على الأقل')
    expect(host.textContent).toContain('التسجيل يبدأ يوم 01/08/2026')
    mocks.movements = [...mocks.movements, mov({ type: 'صرف', qty: 1, businessDate: '2026-09-01' })]
    await act(async () => root.render(null))
    await mount()
    expect(host.querySelector('li')?.textContent).toContain('آخر صرف 01/09/2026')
  })

  it('says when nothing waits, and takes an odd wait as the usual one', async () => {
    mocks.rows = [{ item: item('SCR-01'), balance: 0 }]
    mocks.movements = [mov({ businessDate: '2024-08-01' })]
    await mount('?months=7')
    expect(host.textContent).toContain('مفيش صنف موجود واقف المدة دي')
    expect(host.querySelector('select')?.value).toBe('6')
  })
})
