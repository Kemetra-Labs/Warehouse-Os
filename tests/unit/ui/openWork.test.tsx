import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OpenWork } from '../../../src/ui/screens/OpenDrafts'
import { buttonByText, click } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => h.data }))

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
})

const issue = (id: string, status = 'draft') => ({
  id,
  status,
  number: 12,
  rep: 'مندوب',
  requested: [{}],
})
const receipt = (id: string) => ({
  id,
  status: 'draft',
  supplier: '',
  deliveryNo: '55',
  lines: [{}, {}],
})
const render = (data: Record<string, unknown>): void => {
  h.data = { issueBatches: [], receipts: [], counts: [], ...data }
  act(() =>
    root.render(
      <MemoryRouter>
        <OpenWork />
      </MemoryRouter>,
    ),
  )
}
const links = () => [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))

it('shows nothing when nothing is left open', () => {
  render({ issueBatches: [issue('a', 'posted')] })
  expect(host.textContent).toBe('')
})

it('keeps issues and receipts in one list, each saying what is in it', () => {
  render({ issueBatches: [issue('a')], receipts: [receipt('b')] })
  expect(links()).toEqual(['/issue/a', '/receive/b'])
  expect(host.textContent).toContain('دفعة صرف 12 · مندوب')
  expect(host.textContent).toContain('استلام · من غير شركة')
  expect(host.textContent).toContain('إذن 55 · سطرين')
})

it('shows two of many, and all of them when asked', () => {
  render({ issueBatches: [issue('a'), issue('b')], receipts: [receipt('c'), receipt('d')] })
  expect(links()).toEqual(['/issue/a', '/issue/b'])
  click(buttonByText(host, 'اعرض الكل (4)'))
  expect(links()).toHaveLength(4)
  expect(host.querySelector('button')).toBeNull()
})
