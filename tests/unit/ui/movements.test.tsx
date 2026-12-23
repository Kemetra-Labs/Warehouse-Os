import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IssueRow, MovementRow, ReceiptRow } from '../../../src/domain/entry'
import { MOVEMENT_TYPES, type Item } from '../../../src/domain/types'
import { Movements } from '../../../src/ui/screens/Movements'
import { offsetsOf, rangeFor } from '../../../src/ui/screens/movements/windowing'
import { buttonByText, click, type } from '../../helpers/dom'
import { item } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  data: {
    status: 'ready',
    movements: [] as MovementRow[],
    items: [] as Item[],
    receipts: [] as Partial<ReceiptRow>[],
    issueBatches: [] as Partial<IssueRow>[],
  },
}))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let seq = 0
function move(over: Partial<MovementRow> & Pick<MovementRow, 'type' | 'qty'>): MovementRow {
  seq += 1
  return {
    id: `m${seq}`,
    itemCode: 'SCR-01',
    businessDate: '2026-09-01',
    postedAt: { seconds: seq, nanoseconds: 0 },
    priceMinor: 1000,
    batchNo: null,
    expiry: null,
    docNumber: null,
    reference: null,
    note: null,
    supplier: null,
    source: { kind: 'manual', id: null },
    substituteFor: null,
    reverses: null,
    reason: null,
    deviceId: 'd',
    createdBy: 'u',
    ...over,
  }
}

const ITEMS = [item('SCR-01', { nameAr: 'مسمار عظم' }), item('PLA-28', { nameAr: 'شريحة ساق' })]

const LEDGER: MovementRow[] = [
  move({
    id: 'r1-L1',
    type: MOVEMENT_TYPES.ADD,
    qty: 10,
    priceMinor: 2000,
    businessDate: '2026-09-01',
    source: { kind: 'receipt', id: 'r1' },
  }),
  move({
    id: 'b1-L1',
    type: MOVEMENT_TYPES.ISSUE,
    qty: 4,
    priceMinor: 2000,
    businessDate: '2026-09-05',
    source: { kind: 'issue', id: 'b1' },
  }),
  move({
    id: 'rev-b1-L1',
    type: MOVEMENT_TYPES.ADJUST,
    qty: 4,
    priceMinor: 2000,
    businessDate: '2026-09-06',
    reverses: 'b1-L1',
    reason: 'دفعة متكررة',
    source: { kind: 'issue', id: 'b1' },
  }),
  move({
    id: 'adj',
    type: MOVEMENT_TYPES.ADJUST,
    qty: -1,
    priceMinor: 500,
    itemCode: 'PLA-28',
    businessDate: '2026-09-07',
    reason: 'كسر',
  }),
]

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  mocks.data = {
    status: 'ready',
    movements: LEDGER,
    items: ITEMS,
    receipts: [{ id: 'r1', deliveryNo: '19808953', status: 'posted', cancelReason: null }],
    issueBatches: [{ id: 'b1', number: 7, status: 'cancelled', cancelReason: 'دفعة متكررة' }],
  }
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function Where() {
  const loc = useLocation()
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>
}

function render(url = '/movements'): void {
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/movements" element={<Movements />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
        <Where />
      </MemoryRouter>,
    ),
  )
}

const where = (): string =>
  decodeURIComponent(host.querySelector('[data-testid="where"]')?.textContent ?? '')
const rows = (): HTMLElement[] => [
  ...host.querySelectorAll<HTMLElement>('[data-testid="movement-row"]'),
]
const ids = (): string[] => rows().map((r) => r.dataset.id ?? '')
const totals = (): string[] => [...host.querySelectorAll('dl dd')].map((d) => d.textContent ?? '')

describe('Movements (phone)', () => {
  it('lists every movement newest first, with type word, item, code, signed qty, date, document and price', () => {
    render()
    expect(host.querySelector('h1')?.textContent).toBe('حركات الأصناف')
    expect(ids()).toEqual(['adj', 'rev-b1-L1', 'b1-L1', 'r1-L1'])
    const issue = rows()[2]?.textContent ?? ''
    expect(issue).toContain('صرف')
    expect(issue).toContain('مسمار عظم')
    expect(issue).toContain('SCR-01')
    expect(issue).toContain('-4')
    expect(issue).toContain('05/09/2026')
    expect(issue).toContain('دفعة 7')
    expect(issue).toContain('20.00')
    expect(rows()[3]?.textContent).toContain('إذن 19808953')
    expect(rows()[0]?.textContent).toContain('كسر')
    // A glyph badge beside every type word: never colour alone.
    expect(rows()[0]?.querySelector('svg path')).not.toBeNull()
  })

  it('links a reversal and its original, and dims a cancelled document without hiding it', () => {
    render()
    const [, reversal, original, receipt] = rows()
    expect(original?.textContent).toContain('اتلغت — السبب: دفعة متكررة')
    expect(reversal?.textContent).toContain('بتعكس: صرف -4 من دفعة 7')
    expect(original?.dataset.dim).toBe('true')
    expect(reversal?.dataset.dim).toBe('true')
    expect(original?.textContent).toContain('المستند اتلغى')
    expect(receipt?.dataset.dim).toBeUndefined()
  })

  it('totals what is shown: count, in, out and the net value', () => {
    render()
    // in: 10 + 4 (the reversal); out: 4 + 1; value: 200 - 80 + 80 - 5
    expect(totals()).toEqual(['4', '+14', '-5', '195.00'])
  })

  it('opens the document or the item a row belongs to', () => {
    render()
    expect(rows().map((r) => r.getAttribute('href'))).toEqual([
      '/items/PLA-28',
      '/issue/b1',
      '/issue/b1',
      '/receive/r1',
    ])
    click(rows()[3] ?? null)
    expect(where()).toBe('/receive/r1')
  })

  it('reads its filters from the address', () => {
    render('/movements?type=صرف&item=SCR-01')
    expect(ids()).toEqual(['b1-L1'])
    expect(totals()).toEqual(['1', '+0', '-4', '-80.00'])
    const chip = buttonByText(host, 'صرف')
    expect(chip?.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('SCR-01')
  })

  it('reads a date range and a source from the address', () => {
    render('/movements?from=2026-09-05&to=2026-09-06&source=issue')
    expect(ids()).toEqual(['rev-b1-L1', 'b1-L1'])
    expect(host.querySelector('details')?.open).toBe(true)
  })

  it('writes the chosen filters back into the address', () => {
    render()
    click(buttonByText(host, 'تسوية'))
    expect(where()).toBe('/movements?type=تسوية')
    expect(ids()).toEqual(['adj', 'rev-b1-L1'])
    type(host.querySelector('input[type="search"]'), 'شريحة')
    expect(where()).toBe('/movements?type=تسوية&item=شريحة')
    expect(ids()).toEqual(['adj'])
    click(buttonByText(host, 'يدوي'))
    expect(where()).toContain('source=manual')
    click(buttonByText(host, 'تسوية'))
    expect(where()).toBe('/movements?item=شريحة&source=manual')
  })

  it('sets a quick date range and takes it off again', () => {
    render()
    const before = where()
    click(buttonByText(host, 'النهارده'))
    expect(where()).toMatch(/from=(\d{4}-\d{2}-\d{2})&to=\1$/)
    expect(buttonByText(host, 'النهارده')?.getAttribute('aria-pressed')).toBe('true')
    click(buttonByText(host, 'النهارده'))
    expect(where()).toBe(before)
    click(buttonByText(host, 'الشهر ده'))
    expect(where()).toMatch(/from=\d{4}-\d{2}-01&to=/)
  })

  it('says so when nothing matches, and clears every filter', () => {
    render('/movements?type=مرتجع')
    expect(rows()).toHaveLength(0)
    expect(host.querySelector('[data-testid="movements-none"]')?.textContent).toContain(
      'مفيش حركات بالشروط دي',
    )
    click(buttonByText(host, 'امسح الفلاتر وشوف الكل'))
    expect(where()).toBe('/movements')
    expect(ids()).toHaveLength(4)
  })

  it('has an empty state for a ledger with no movements', () => {
    mocks.data = { ...mocks.data, movements: [] }
    render()
    expect(host.querySelector('[data-testid="movements-empty"]')?.textContent).toContain(
      'لسه مفيش ولا حركة',
    )
    expect(host.querySelector('[role="group"]')).toBeNull()
  })

  it('waits while the data loads', () => {
    mocks.data = { ...mocks.data, status: 'loading', movements: [] }
    render()
    expect(host.textContent).toContain('جاري التحميل')
  })

  it('renders only a window of a long ledger', () => {
    mocks.data = {
      ...mocks.data,
      movements: Array.from({ length: 600 }, (_, i) =>
        move({ id: `x${i}`, type: MOVEMENT_TYPES.ADD, qty: 1 }),
      ),
    }
    render()
    const shown = rows().length
    expect(shown).toBeGreaterThan(0)
    expect(shown).toBeLessThan(60)
    const list = host.querySelector('ul[aria-label="الحركات"]')
    expect(list?.querySelector('li')?.getAttribute('aria-setsize')).toBe('600')
    expect(totals()[0]).toBe('600')
  })
})

describe('Movements (wide)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('min-width: 900px'),
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
  })

  it('shows a table with column headers and opens a row on tap', () => {
    render()
    const table = host.querySelector('table')
    expect(table).not.toBeNull()
    expect([...host.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
      'النوع',
      'الصنف',
      'الكمية',
      'التاريخ',
      'المستند',
      'السعر',
      'القيمة',
    ])
    expect(table?.getAttribute('aria-rowcount')).toBe('5')
    expect(ids()).toEqual(['adj', 'rev-b1-L1', 'b1-L1', 'r1-L1'])
    expect(rows()[0]?.textContent).toContain('-5.00')
    click(rows()[3]?.querySelector('td') ?? null)
    expect(where()).toBe('/receive/r1')
  })

  it('dates the paper by the day it is printed, not the day the screen was opened', () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') })
    render()
    expect(host.textContent).toContain('طُبع بتاريخ 23/12/2026')

    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'))
    act(() => void window.dispatchEvent(new Event('beforeprint')))
    expect(host.textContent).toContain('طُبع بتاريخ 24/12/2026')
    act(() => void window.dispatchEvent(new Event('afterprint')))
    vi.useRealTimers()
  })
})

describe('windowing', () => {
  it('adds measured heights and estimates into offsets', () => {
    expect(offsetsOf(['a', 'b', 'c'], new Map([['b', 50]]), 100)).toEqual([0, 100, 150, 250])
    expect(offsetsOf([], new Map(), 100)).toEqual([0])
  })

  it('finds the rows that meet the viewport, with overscan, clamped', () => {
    const offsets = offsetsOf(
      Array.from({ length: 100 }, (_, i) => String(i)),
      new Map(),
      10,
    )
    expect(rangeFor(offsets, 0, 50, 0)).toEqual({ start: 0, end: 5 })
    expect(rangeFor(offsets, 105, 155, 0)).toEqual({ start: 10, end: 16 })
    expect(rangeFor(offsets, 105, 155, 3)).toEqual({ start: 7, end: 19 })
    expect(rangeFor(offsets, -500, -100, 2)).toEqual({ start: 0, end: 3 })
    expect(rangeFor(offsets, 5000, 6000, 2)).toEqual({ start: 97, end: 100 })
    expect(rangeFor([0], 0, 100, 2)).toEqual({ start: 0, end: 0 })
  })
})
