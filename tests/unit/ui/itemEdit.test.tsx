import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ItemEdit } from '../../../src/ui/screens/ItemEdit'
import { buttonByText, click, flush, inputByLabel, type } from '../../helpers/dom'
import { item } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  update: vi.fn((..._args: unknown[]) => Promise.resolve()),
}))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/data/repos/items', () => ({ updateItem: mocks.update, saveItem: vi.fn() }))

let host: HTMLDivElement
let root: Root
const hold = (over: Parameters<typeof item>[1]): void => {
  const items = [item('SCR-01', { nameAr: 'مسمار', page: 1, ...over })]
  mocks.data = { items, stored: { items }, movements: [] }
}

beforeEach(() => {
  localStorage.clear()
  mocks.update.mockClear()
  hold({ location: 'رف 1' })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function open(): Promise<void> {
  act(() => root.unmount())
  root = createRoot(host)
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/items/SCR-01/edit']}>
        <Routes>
          <Route path="/items/:code/edit" element={<ItemEdit />} />
          <Route path="/items/:code" element={<p>كارت</p>} />
        </Routes>
      </MemoryRouter>,
    ),
  )
  await flush()
}
const field = (label: string) => inputByLabel(host, label)
const notice = () => host.querySelector('[data-testid="kept-form"]')

it('keeps what is typed, and saves only that over what changed meanwhile', async () => {
  await open()
  type(field('الخامة'), 'تيتانيوم')
  // Another device moves the item before this form is opened again.
  hold({ location: 'رف 9' })
  await open()
  expect(notice()).not.toBeNull()
  expect(field('الخامة')?.value).toBe('تيتانيوم')
  click(buttonByText(host, 'حفظ'))
  await flush()
  expect(mocks.update.mock.calls[0]?.[1]).toEqual({ material: 'تيتانيوم' })
  await open()
  expect(notice()).toBeNull()
})

it('keeps a price that is not a number as a mistake, not as no price', async () => {
  await open()
  type(field('السعر (جنيه)'), 'abc')
  type(field('حد الطلب اليدوي (اختياري)'), 'abc')
  await open()
  expect(buttonByText(host, 'حفظ')?.disabled).toBe(true)
  click(buttonByText(host, 'امسحه'))
  expect(buttonByText(host, 'حفظ')?.disabled).toBe(false)
})

it('shows a typed price against the one a receipt brought meanwhile', async () => {
  hold({ priceMinor: 9_000 })
  await open()
  type(field('السعر (جنيه)'), '100')
  hold({ priceMinor: 11_000 })
  await open()
  expect(field('السعر (جنيه)')?.value).toBe('100')
  expect(host.textContent).toContain('السعر القديم 110.00')
})

it('leaves alone a price that a receipt changed while another field was typed', async () => {
  hold({ priceMinor: 9_000 })
  await open()
  type(field('الخامة'), 'تيتانيوم')
  hold({ priceMinor: 11_000 })
  await open()
  click(buttonByText(host, 'حفظ'))
  await flush()
  expect(mocks.update.mock.calls[0]?.[1]).toEqual({ material: 'تيتانيوم' })
})

it('forgets what was typed when the edit is given up', async () => {
  await open()
  type(field('الخامة'), 'تيتانيوم')
  click([...host.querySelectorAll('a')].find((a) => a.textContent === 'إلغاء')!)
  await open()
  expect(notice()).toBeNull()
  expect(field('الخامة')?.value).not.toBe('تيتانيوم')
})
