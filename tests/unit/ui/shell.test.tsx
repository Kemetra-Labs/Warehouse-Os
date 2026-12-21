import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isTaskPath, NAV_ITEMS, QUICK_ACTIONS } from '../../../src/app/nav'
import { RouteSkeleton } from '../../../src/app/RouteSkeleton'
import { Shell } from '../../../src/app/Shell'
import { click } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

function render(el: ReactElement): void {
  act(() => root.render(el))
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function app(path: string): ReactElement {
  return (
    <MemoryRouter key={path} initialEntries={[path]}>
      <Routes>
        <Route element={<Shell />}>
          <Route path="*" element={<Where />} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

const nav = (): HTMLElement | null => host.querySelector('nav[aria-label="التنقل الرئيسي"]')
const where = (): string => host.querySelector('[data-testid="where"]')?.textContent ?? ''
const fab = (): HTMLButtonElement | null =>
  host.querySelector('button[aria-label="عملية جديدة: استلام أو صرف"]')

describe('nav', () => {
  it('has four places: home, items, movements, more', () => {
    expect(NAV_ITEMS.map((i) => [i.label, i.to])).toEqual([
      ['الرئيسية', '/'],
      ['الأصناف', '/items'],
      ['الحركات', '/movements'],
      ['المزيد', '/more'],
    ])
    expect(QUICK_ACTIONS.map((a) => a.to)).toEqual(['/receive', '/issue'])
  })

  it('treats a receipt or an issue as a task', () => {
    for (const p of ['/receive', '/receive/abc', '/issue', '/issue/x-1']) {
      expect(isTaskPath(p), p).toBe(true)
    }
    for (const p of ['/', '/items', '/movements', '/receiver', '/issues', '/more']) {
      expect(isTaskPath(p), p).toBe(false)
    }
  })
})

describe('Shell', () => {
  it('shows the bottom bar: two places, the +, two places', () => {
    render(app('/'))
    const children = [...(nav()?.children ?? [])]
    expect(children.slice(0, 5).map((c) => c.textContent || c.getAttribute('aria-label'))).toEqual([
      'الرئيسية',
      'الأصناف',
      'عملية جديدة: استلام أو صرف',
      'الحركات',
      'المزيد',
    ])
    const active = nav()?.querySelector('a[aria-current="page"]')
    expect(active?.textContent).toBe('الرئيسية')
  })

  it('opens a sheet with receive and issue from the +, and a choice starts the task', () => {
    render(app('/items'))
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    click(fab())
    expect(fab()?.getAttribute('aria-expanded')).toBe('true')
    const dialog = host.querySelector('[role="dialog"]')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    const links = [...(dialog?.querySelectorAll('a') ?? [])]
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['استلام', '/receive'],
      ['صرف', '/issue'],
    ])
    click(links[1] ?? null)
    expect(where()).toBe('/issue')
    // Task mode: the flow gets the whole screen.
    expect(nav()).toBeNull()
    expect(fab()).toBeNull()
  })

  it('closes the sheet on Escape without moving', () => {
    render(app('/'))
    click(fab())
    const dialog = host.querySelector('[role="dialog"]')
    act(() => {
      dialog?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(fab()?.getAttribute('aria-expanded')).toBe('false')
    expect(where()).toBe('/')
  })

  it('hides the navigation on a receipt or an issue', () => {
    render(app('/receive/r-1'))
    expect(nav()).toBeNull()
    expect(host.querySelector('[data-task="true"]')).not.toBeNull()
    expect(document.documentElement.dataset.task).toBe('true')
    render(app('/movements'))
    expect(nav()).not.toBeNull()
    expect(host.querySelector('[data-task]')).toBeNull()
    // The update snackbar reads this to move clear of a task footer.
    expect(document.documentElement.dataset.task).toBeUndefined()
  })

  it('puts the two jobs in the rail as links too (shown on a wide screen)', () => {
    render(app('/'))
    const group = nav()?.querySelector('[role="group"][aria-label="عملية جديدة"]')
    expect([...(group?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toEqual([
      '/receive',
      '/issue',
    ])
  })

  it('opens the unsent screen from the sync pill, and says offline when the network goes', () => {
    render(app('/'))
    const pill = (): HTMLButtonElement | null => host.querySelector('header button')
    expect(pill()?.textContent).toBe('متزامن')
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    expect(pill()?.textContent).toBe('أوفلاين')
    online.mockReturnValue(true)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(pill()?.textContent).toBe('متزامن')
    click(pill())
    expect(where()).toBe('/unsent')
  })
})

describe('RouteSkeleton', () => {
  it('is a busy status with words for a screen reader', () => {
    render(<RouteSkeleton />)
    const status = host.querySelector('[role="status"]')
    expect(status?.getAttribute('aria-busy')).toBe('true')
    expect(status?.textContent).toBe('جاري التحميل...')
  })
})
