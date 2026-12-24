import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  allDocuments,
  type BatchLike,
  type ReceiptLike,
  type StoreDocument,
} from '../../../src/domain/documents'
import { DocumentsView } from '../../../src/ui/screens/Documents'
import { click } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const receipt: ReceiptLike = {
  id: 'r1',
  status: 'posted',
  businessDate: '2026-12-23',
  postedAt: { seconds: 2, nanoseconds: 0 },
  deliveryNo: '512',
  supplier: 'المركز الدولي',
  invoiceNo: '9001',
  lines: [{ diffReason: 'كرتونة مفتوحة' }, {}, {}],
}
const batch: BatchLike = {
  id: 'b1',
  status: 'cancelled',
  businessDate: '2026-12-22',
  postedAt: { seconds: 1, nanoseconds: 0 },
  number: 4,
  rep: 'كريم فتحي',
  permits: ['11', '12'],
  requested: [1],
}
const count = {
  id: 'c1',
  status: 'draft' as const,
  businessDate: '2026-12-21',
  postedAt: null,
  scope: 'all',
  lines: [],
}

let wide = true
let host: HTMLDivElement
let root: Root

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function show(text: string, records: readonly StoreDocument[] = []): void {
  act(() =>
    root.render(
      <MemoryRouter key={text} initialEntries={['/documents']}>
        <Routes>
          <Route
            path="/documents"
            element={
              <DocumentsView
                status="ready"
                documents={allDocuments([receipt], [batch], [count])}
                kind={null}
                records={records}
                text={text}
                onText={() => undefined}
              />
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    ),
  )
}

beforeEach(() => {
  wide = true
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  show('')
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const rows = (): HTMLTableRowElement[] => [...host.querySelectorAll('tbody tr')] as never
const cells = (row: HTMLTableRowElement): (string | null)[] =>
  [...row.cells].map((c) => c.textContent)

describe('the documents on a laptop', () => {
  it('are a table with a line each, and no list beside it', () => {
    expect(host.querySelector('ul[aria-label="المستندات"]')).toBeNull()
    const [draft, received, issued] = rows()
    expect(cells(draft!).slice(0, 2)).toEqual(['جرد', 'محضر الجرد'])
    expect(cells(draft!)[6]).toBe('مسودة')
    expect(cells(received!)).toEqual([
      'استلام',
      'إذن 512',
      '23/12/2026 الأربعاء',
      'المركز الدولي',
      '9001',
      '3 أصناف',
      'معتمد',
    ])
    expect(cells(issued!).slice(1, 5)).toEqual([
      'دفعة 4',
      '22/12/2026 الثلاثاء',
      'كريم فتحي',
      '11, 12',
    ])
    expect(cells(issued!)[6]).toBe('ملغي')
    const links = [...host.querySelectorAll('tbody a')].map((a) => a.getAttribute('aria-label'))
    expect(links).toEqual(['محضر الجرد 21/12/2026', 'استلام · إذن 512', 'صرف · دفعة 4'])
  })

  const where = (): string | undefined =>
    host.querySelector('[data-testid="where"]')?.textContent ?? undefined

  it('open from anywhere on their line', () => {
    click(rows()[1]!.cells[3]!)
    expect(where()).toBe('/receive/r1')
  })

  it('stay put while something on the line is being selected', () => {
    vi.spyOn(window, 'getSelection').mockReturnValueOnce({ toString: () => '9001' } as Selection)
    click(rows()[1]!.cells[4]!)
    expect(where()).toBeUndefined()
  })
})

describe('what a search found', () => {
  const settled: StoreDocument = {
    key: 'm-a',
    kind: 'adjust',
    status: 'posted',
    title: 'تسوية',
    ref: 'تسوية',
    party: '',
    item: 'مسمار كورتيكال',
    numbers: [],
    notes: [{ label: 'السبب', text: 'كرتونة وقعت' }],
    items: 1,
    businessDate: '2026-12-20',
    cancelled: false,
    link: '/movements?item=SCR-01',
    postedMs: 1,
  }
  const notes = (): (string | null)[] =>
    [...host.querySelectorAll('[data-testid="found-note"]')].map((n) => n.textContent)

  it.each([true, false])('says by which note, documents first (wide: %s)', (isWide) => {
    wide = isWide
    show('كرتونة', [settled])
    expect(host.querySelectorAll('[data-testid="document"]')).toHaveLength(2)
    expect(notes()).toEqual(['سبب الفرق: كرتونة مفتوحة', 'السبب: كرتونة وقعت'])
    expect(host.textContent).toContain('مسمار كورتيكال')
  })

  it('leaves the ledger lines out until something is typed', () => {
    show(' ', [settled])
    expect(host.querySelectorAll('[data-testid="document"]')).toHaveLength(3)
    expect(notes()).toEqual([])
  })
})
