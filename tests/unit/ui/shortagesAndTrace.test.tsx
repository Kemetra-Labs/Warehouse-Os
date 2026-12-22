import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Shortages from '../../../src/ui/screens/reports/Shortages'
import TraceBatch from '../../../src/ui/screens/reports/TraceBatch'
import { flush, type } from '../../helpers/dom'
import { issueDoc, issueMovements, item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const batch = issueDoc()
const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, rows: [] as unknown[] }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/data/useLedger', () => ({ useLedger: () => ({ rows: mocks.rows }) }))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  mocks.rows = [
    { item: item('SCR-01'), balance: 0 },
    { item: item('SCR-02'), balance: 7 },
  ]
  mocks.data = {
    issueBatches: [batch],
    movements: [
      mov({
        qty: 9,
        batchNo: 'B-1',
        supplier: 'شركة الأمل',
        docNumber: 'D-1',
        businessDate: '2026-10-01',
        source: { kind: 'receipt', id: 'r1' },
      }),
      ...issueMovements(batch).map((m, i) =>
        i === 2 ? { ...m, substituteFor: { itemCode: 'SCR-01', qty: 1 } } : m,
      ),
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
async function mount(path: string, screen: 'shortages' | 'trace'): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        {screen === 'shortages' ? <Shortages /> : <TraceBatch />}
      </MemoryRouter>,
    ),
  )
  await flush()
}

describe('the shortages report', () => {
  it('shows what was missing, what went in its place, and the difference', async () => {
    await mount('/?from=2026-10-01&to=2026-10-31', 'shortages')
    const cells = [...host.querySelectorAll('tbody td')].map((td) => td.textContent)
    expect(cells.slice(5, 9)).toEqual(['1', '1', 'SCR-02 (1)', '-75.50'])
    expect(host.textContent).toContain('من 01/10/2026 لحد 31/10/2026')
  })

  it('says when nothing was missing, and has nothing to print', async () => {
    await mount('/?from=2026-11-01&to=2026-11-30', 'shortages')
    expect(host.textContent).toContain('مفيش صنف نقص')
    expect(host.querySelector('button')?.disabled).toBe(true)
  })

  it('reads dates typed the wrong way round as the same period', async () => {
    await mount('/?from=2026-10-31&to=2026-10-01', 'shortages')
    expect(host.textContent).toContain('من 01/10/2026 لحد 31/10/2026')
    expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
  })

  it('starts two months back when the address says nothing, or nonsense', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') })
    await mount('/?from=soon', 'shortages')
    vi.useRealTimers()
    expect(host.textContent).toContain('من 01/10/2026 لحد 22/12/2026')
  })
})

describe('the batch trace', () => {
  it('asks for a number, then says where it came from and could have gone', async () => {
    await mount('/', 'trace')
    expect(host.textContent).toContain('اكتب رقم التشغيلة')
    type(host.querySelector('input'), 'b-1')
    expect(host.textContent).toContain('شركة الأمل')
    expect(host.querySelector('a[href="/receive/r1"]')).not.toBeNull()
    expect(host.querySelector('a[href="/issue/b1"]')).not.toBeNull()
    expect(host.textContent).toContain('أذون 1001، 1002')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('مش أكيد')
    expect(host.querySelector('dl')?.textContent).toContain('بالرقم ده0')
    type(host.querySelector('input'), 'b-9')
    expect(host.textContent).toContain('ما اتسجلش في أي استلام')
    type(host.querySelector('input'), 'b1')
    expect(host.querySelector('[role="status"] a')?.getAttribute('href')).toBe('/?no=B-1')
  })

  it('says what it cannot know', async () => {
    const more = [
      mov({ qty: 20, businessDate: '2026-10-01' }),
      mov({ type: 'تسوية', qty: -4 }),
      mov({ type: 'صرف', qty: 6, source: { kind: 'import', id: null } }),
    ]
    mocks.data.movements = [...(mocks.data.movements as unknown[]), ...more]
    mocks.rows = [{ item: item('SCR-01'), balance: -1 }]
    await mount('/?no=B-1', 'trace')
    expect(host.textContent).toContain('مش معروف، بص على الرف')
    expect(host.textContent).toContain('دخل من الصنف ده 20 من غير رقم تشغيلة')
    expect(host.textContent).toContain('اتصرف من الصنف 6 في ملف الإكسيل')
    expect(host.textContent).toContain('ونقص من الصنف 4 بالتسوية')
  })
})
