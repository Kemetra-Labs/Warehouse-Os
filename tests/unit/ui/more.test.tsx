import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Tile } from '../../../src/ui/screens/HomeTile'
import { MORE_LINKS, More, moreGroups, REPORT_LINKS } from '../../../src/ui/screens/More'
import { UnreadableDocs } from '../../../src/ui/screens/Unsent'
import { flush } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { entries: [] as unknown[] }
  const data = {
    invalidDocs: [] as unknown[],
    outbox: {
      list: () => Promise.resolve(state.entries),
      subscribe: () => () => undefined,
    },
  }
  return { state, data }
})

vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.state.entries = []
  mocks.data.invalidDocs = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(el: ReactElement): Promise<void> {
  await act(async () => root.render(<MemoryRouter>{el}</MemoryRouter>))
  await flush()
}

describe('More', () => {
  it('gathers every report and office job, grouped by the work it is for', async () => {
    await mount(<More />)
    expect(host.querySelector('h1')?.textContent).toBe('المزيد')
    const groups = [...host.querySelectorAll('ul')].map((ul) => [
      ul.getAttribute('aria-label'),
      [...ul.querySelectorAll('a')].map((a) => [
        a.getAttribute('href'),
        a.querySelector('span span')?.textContent,
      ]),
    ])
    expect(groups).toEqual([
      [
        'الشغل المتكرر',
        [
          ['/reports/day', 'ورقة آخر اليوم'],
          ['/reports/monthly', 'كشف الحركة الشهري'],
          ['/reports/month-end', 'ملف آخر الشهر'],
          ['/reports/reorder', 'كشف الطلبات'],
          ['/count', 'الجرد'],
          ['/company-return', 'مرتجع للشركة'],
          ['/loans', 'السلف مع المستشفيات'],
          ['/signed', 'الورق الموقّع'],
        ],
      ],
      [
        'حسابات',
        [
          ['/reports/reps', 'كشف حساب المندوب'],
          ['/reports/companies', 'كشف حساب الشركة'],
          ['/reports/delivery', 'التزام الشركات'],
          ['/reports/missing', 'متابعة الناقص'],
          ['/reports/handover', 'محضر تسليم العهدة'],
        ],
      ],
      [
        'متابعة الأصناف',
        [
          ['/reports/expiry', 'الصلاحيات'],
          ['/reports/shortages', 'العجز والبدائل'],
          ['/reports/repeated', 'العجز المتكرر في الجرد'],
          ['/reports/stagnant', 'الأصناف الراكدة'],
          ['/reports/prices', 'تغير الأسعار'],
          ['/reports/batch', 'تتبّع تشغيلة'],
          ['/reports/cards', 'كروت تعريف الأصناف'],
        ],
      ],
      [
        'الملفات والإعدادات',
        [
          ['/exports', 'التصدير والطباعة'],
          ['/import', 'الاستيراد'],
          ['/unsent', 'المستندات اللي ما اتبعتتش'],
          ['/settings', 'الإعدادات'],
          ['/training', 'وضع التدريب'],
        ],
      ],
    ])
    expect(host.querySelector('[data-testid="unsent-count"]')).toBeNull()
  })

  it('leaves no place out: what no group names is regular work', () => {
    const grouped = moreGroups().flatMap((g) => g.links.map((l) => l.to))
    expect([...grouped].sort()).toEqual([...REPORT_LINKS, ...MORE_LINKS].map((l) => l.to).sort())
  })

  it('counts the documents in the outbox on the unsent row', async () => {
    mocks.state.entries = [{ id: 'a' }, { id: 'b' }]
    await mount(<More />)
    expect(host.querySelector('[data-testid="unsent-count"]')?.textContent).toBe('2')
    const unsent = host.querySelector('a[href="/unsent"]')
    expect(unsent?.getAttribute('aria-label')).toBe('المستندات اللي ما اتبعتتش: 2 مستند')
  })

  it('counts unreadable stored documents too, as the sync pill does', async () => {
    mocks.state.entries = [{ id: 'a' }]
    mocks.data.invalidDocs = [{ collection: 'entries', id: 'x', message: 'bad' }]
    await mount(<More />)
    expect(host.querySelector('[data-testid="unsent-count"]')?.textContent).toBe('2')
  })
})

describe('UnreadableDocs', () => {
  it('lists each unreadable stored document with its collection, id and message', async () => {
    await mount(
      <UnreadableDocs
        docs={[
          { collection: 'entries', id: 'rcv-7', message: 'movements.0.qty: expected number' },
          { collection: 'odd', id: 'x', message: 'bad' },
        ]}
      />,
    )
    expect(host.querySelector('h2')?.textContent).toContain('ما قدرناش نقراها (2)')
    const rows = [...host.querySelectorAll('li')].map((li) => li.textContent)
    expect(rows[0]).toContain('المستندات المعتمدة')
    expect(rows[0]).toContain('rcv-7')
    expect(rows[0]).toContain('movements.0.qty: expected number')
    expect(rows[1]).toContain('odd')
    expect(host.querySelector('bdi')?.getAttribute('dir')).toBe('ltr')
  })

  it('shows nothing when every document reads', async () => {
    await mount(<UnreadableDocs docs={[]} />)
    expect(host.textContent).toBe('')
  })
})

describe('Home tile', () => {
  it('opens its filtered list, filled when non-zero and hollow at zero', async () => {
    await mount(
      <>
        <Tile value={3} label="نافد" tone="short" glyph="M4 4l8 8" to="/items?filter=out" />
        <Tile value={0} label="تحتاج طلب" tone="attn" glyph="M8 3v6" to="/items?filter=reorder" />
      </>,
    )
    const [out, reorder] = [...host.querySelectorAll('a')]
    expect(out?.getAttribute('href')).toBe('/items?filter=out')
    expect(out?.getAttribute('aria-label')).toBe('نافد: 3، افتح القايمة')
    expect(out?.className).toContain('short')
    expect(reorder?.getAttribute('href')).toBe('/items?filter=reorder')
    expect(reorder?.className).toContain('hollow')
  })
})
