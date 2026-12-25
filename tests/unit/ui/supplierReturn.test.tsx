import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ReturnAttempt } from '../../../src/data/posting'
import { supplierReturns, type ReturnInput } from '../../../src/domain/supplierReturn'
import { NewReturnView, ReturnDetail } from '../../../src/ui/screens/SupplierReturn'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/data/DataProvider', () => ({ useData: () => ({}) }))
vi.mock('../../../src/data/PhotosProvider', () => ({ usePhotos: () => ({ photos: new Map() }) }))

let host: HTMLDivElement
let root: Root
const items = [item('SCR-01')]

beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(node: React.ReactNode): Promise<void> {
  await act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>))
  await flush()
}

const select = (el: HTMLSelectElement, value: string): void => {
  act(() => {
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it('saves a permit once the company, the items and the reason are there', async () => {
  const onSave = vi.fn<(p: ReturnInput) => Promise<ReturnAttempt>>(() =>
    Promise.resolve({ ok: true, committed: Promise.resolve('acked') }),
  )
  const onSaved = vi.fn()
  await mount(
    <NewReturnView
      items={items}
      companies={['شركة الأمل']}
      movements={[mov({ qty: 3 })]}
      number={7}
      today="2026-10-12"
      onSave={onSave}
      onSaved={onSaved}
    />,
  )
  const save = () => buttonByText(host, 'سجّل المرتجع')!
  expect(save().disabled).toBe(true)
  select(host.querySelector('select')!, 'شركة الأمل')
  click(buttonByText(host, 'ضيف صنف'))
  await flush()
  type(document.querySelector('[aria-label="ابحث عن الصنف"]'), 'SCR')
  click([...document.querySelectorAll('li button')].find((b) => b.textContent?.includes('SCR-01'))!)
  type(host.querySelector('[aria-label="كمية SCR-01"]'), '4')
  click(buttonByText(host, 'تالف'))
  expect(host.textContent).toContain('الرصيد 3 بس')
  expect(save().disabled).toBe(true)
  type(host.querySelector('[aria-label="كمية SCR-01"]'), '2')
  expect(save().disabled).toBe(false)
  click(save())
  await flush()
  expect(onSave).toHaveBeenCalledOnce()
  expect(onSave.mock.calls[0]?.[0]).toMatchObject({
    number: 7,
    supplier: 'شركة الأمل',
    reason: 'تالف',
    lines: [{ itemCode: 'SCR-01', qty: 2, priceMinor: 12_550 }],
  })
  expect(onSaved).toHaveBeenCalledWith(onSave.mock.calls[0]?.[0].id)
})

it('keeps what is typed when the screen is left, until it is saved or wiped', async () => {
  const onSave = vi.fn<(p: ReturnInput) => Promise<ReturnAttempt>>(() =>
    Promise.resolve({ ok: true, committed: Promise.resolve('acked') }),
  )
  const form = (today: string) => (
    <NewReturnView
      items={items}
      companies={['شركة الأمل']}
      movements={[mov({ qty: 9 })]}
      number={7}
      today={today}
      onSave={onSave}
      onSaved={vi.fn()}
    />
  )
  const leave = () => {
    act(() => root.unmount())
    root = createRoot(host)
  }
  const notice = () => host.querySelector('[data-testid="kept-form"]')
  const add = async () => {
    click(buttonByText(host, 'ضيف صنف'))
    await flush()
    type(document.querySelector('[aria-label="ابحث عن الصنف"]'), 'SCR')
    const found = [...document.querySelectorAll('li button')]
    click(found.find((b) => b.textContent?.includes('SCR-01'))!)
  }
  await mount(form('2026-10-12'))
  expect(notice()).toBeNull()
  expect(document.documentElement.dataset.unsaved).toBeUndefined()
  select(host.querySelector('select')!, 'شركة الأمل')
  await add()
  type(host.querySelector('[aria-label="كمية SCR-01"]'), '2')
  // Left open past midnight: the date nobody typed is still not of the person's choosing.
  await mount(form('2026-10-13'))
  // The offer to reload for a new version waits.
  expect(document.documentElement.dataset.unsaved).toBe('true')
  leave()
  expect(document.documentElement.dataset.unsaved).toBeUndefined()

  // The next day: what was typed is there, on the new day, and says so.
  await mount(form('2026-10-13'))
  expect(notice()?.textContent).toContain('رجّعنا')
  expect(host.querySelector('select')?.value).toBe('شركة الأمل')
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')?.value).toBe('2026-10-13')
  const qty = () =>
    [...host.querySelectorAll<HTMLInputElement>('[aria-label="كمية SCR-01"]')].map((i) => i.value)
  expect(qty()).toEqual(['2'])
  // A line added to the ones that came back is a line of its own.
  await add()
  type(host.querySelectorAll('[aria-label="كمية SCR-01"]')[1]!, '3')
  expect(qty()).toEqual(['2', '3'])

  click(buttonByText(host, 'امسحه'))
  expect(qty()).toEqual([])
  click(buttonByText(host, 'تراجع'))
  expect(qty()).toEqual(['2', '3'])

  click(buttonByText(host, 'تالف'))
  click(buttonByText(host, 'سجّل المرتجع'))
  await flush()
  expect(onSave).toHaveBeenCalledOnce()
  leave()
  await mount(form('2026-10-13'))
  expect(notice()).toBeNull()
  expect(qty()).toEqual([])
})

const row = mov({
  id: 'sr-a-L1',
  type: 'تسوية',
  qty: -2,
  docNumber: '7',
  supplier: 'شركة الأمل',
  reason: 'تالف',
  source: { kind: 'manual', id: 'sr-a' },
})

it('shows a permit with its paper, and offers to cancel it while it stands', async () => {
  const [permit] = supplierReturns([row])
  await mount(<ReturnDetail permit={permit!} items={items} onCancel={vi.fn()} />)
  expect(host.textContent).toContain('إذن مرتجع رقم 7')
  expect(host.querySelector('[data-testid="permit-paper"]')?.textContent).toContain('مندوب الشركة')
  expect(buttonByText(host, 'إلغاء إذن المرتجع')).not.toBeNull()
})

it('says a cancelled permit is cancelled, and offers no second cancel', async () => {
  const undo = mov({ id: 'rev-sr-a-L1', type: 'تسوية', qty: 2, reverses: row.id, reason: 'غلط' })
  const [permit] = supplierReturns([row, undo])
  await mount(<ReturnDetail permit={permit!} items={items} onCancel={vi.fn()} />)
  expect(host.textContent).toContain('الإذن ده اتلغى')
  expect(host.querySelector('[data-testid="permit-paper"]')?.textContent).toContain('ملغي')
  expect(buttonByText(host, 'إلغاء إذن المرتجع')).toBeNull()
})
