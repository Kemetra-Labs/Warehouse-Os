import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ManualAttempt } from '../../../src/data/posting'
import type { ItemRow } from '../../../src/data/deriveLedger'
import type { ManualInput } from '../../../src/domain/adjust'
import type { NegativeTrail } from '../../../src/domain/negative'
import { Adjust, AdjustView } from '../../../src/ui/screens/Adjust'
import { initialForm, toManualInput } from '../../../src/ui/screens/adjustForm'
import { buttonByText, click, flush, inputByLabel, type } from '../../helpers/dom'
import { item } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ rows: [] as unknown[], post: vi.fn() }))
vi.mock('../../../src/data/repos/movements', () => ({ postManualMovement: mocks.post }))
vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/useLedger', () => ({
  useLedger: () => ({ byCode: new Map([['SCR-01', rowOf(9)]]) }),
}))
vi.mock('../../../src/data/DataProvider', () => {
  const outbox = { list: () => Promise.resolve(mocks.rows), subscribe: () => () => undefined }
  const none = { movements: [], receipts: [], issueBatches: [] }
  return { useData: () => ({ outbox, ...none, issueBatchesLoaded: true, stale: false }) }
})

let host: HTMLDivElement
let root: Root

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

const TODAY = '2026-10-12'
const SCR = item('SCR-01', { nameAr: 'مسمار قشري', priceMinor: 1250 })

const rowOf = (balance: number): ItemRow => ({
  item: SCR,
  balance,
  issued: 0,
  reorder: 5,
  status: 'x',
  pendingSettlement: balance < 0,
  lastPostedAt: null,
  changedSinceSeen: false,
})

const TRAIL: NegativeTrail = {
  crossed: { day: '2026-10-10', qty: 3, label: 'كريم', link: '/issue/b7', reason: 'مستعجل' },
  deliveries: [{ id: 'd1', supplier: '', day: '2026-10-11', counted: 0, invoiced: 4 }],
  receipts: [{ id: 'r1', supplier: 'الأمل', deliveryNo: '55', day: '2026-10-01', qty: 1 }],
  batches: [{ id: 'b7', number: 7, rep: 'كريم', day: '2026-10-10', qty: 3 }],
  moves: 4,
}
const COUNT = 'حاجة تانية أو مش عارف، هعدّ الرف'
const SHELF = 'موجود على الرف كام؟ (لو مفيش اكتب 0)'

const ok: ManualAttempt = { ok: true, committed: Promise.resolve('acked') }

async function mount(el: ReactElement): Promise<void> {
  await act(async () => root.render(<MemoryRouter>{el}</MemoryRouter>))
  await flush()
}

const view = (
  balance: number,
  onSave: (i: ManualInput) => Promise<ManualAttempt>,
  over: { trail?: NegativeTrail; draftsKnown?: boolean } = {},
) => (
  <AdjustView
    row={rowOf(balance)}
    trail={TRAIL}
    draftsKnown
    today={TODAY}
    onSave={onSave}
    {...over}
  />
)

const field = (label: string) => inputByLabel(host, label)
/** Every link after the one back to the card. */
const links = () => [...host.querySelectorAll('a')].slice(1).map((a) => a.getAttribute('href'))
const pick = (label: string) => {
  const option = [...host.querySelectorAll('label')].find((l) => l.textContent === label)
  click(option?.querySelector('input') ?? null)
}
const save = (text: string) => buttonByText(host, text)

describe('the adjust form state', () => {
  it('opens as an empty return', () => {
    expect(initialForm(TODAY)).toMatchObject({
      kind: 'return',
      qtyText: '',
      reason: '',
    })
  })

  it('signs a decrease, and never names a batch', () => {
    const form = {
      ...initialForm(TODAY),
      kind: 'adjust' as const,
      direction: 'down' as const,
      qtyText: '2',
    }
    expect(toManualInput(form, { itemCode: 'SCR-01', priceMinor: 1 })).toMatchObject({
      ok: true,
      input: { qty: -2, batchNo: null, expiry: null },
    })
  })

  it('reports text that is not a quantity', () => {
    const base = initialForm(TODAY)
    const target = { itemCode: 'SCR-01', priceMinor: 1 }
    expect(toManualInput({ ...base, qtyText: '1.5' }, target)).toMatchObject({ ok: false })
  })
})

describe('AdjustView', () => {
  it('has an Arabic heading and the item, balance and pending settlement', async () => {
    await mount(view(-2, () => Promise.resolve(ok)))
    expect(host.querySelector('h1')?.textContent).toBe('مرتجع وتسوية')
    expect(host.textContent).toContain('مسمار قشري')
    expect(host.textContent).toContain('تسوية معلّقة')
  })

  it('asks why the balance is below zero before it offers anything to save', async () => {
    await mount(view(-2, () => Promise.resolve(ok)))
    expect(host.textContent).toContain('الرصيد بالسالب ليه؟')
    expect(host.textContent).toContain('نزل تحت الصفر يوم 10/10/2026 بحركة نقّصت 3')
    expect(host.textContent).toContain('السبب المكتوب وقتها: مستعجل')
    expect(field('الكمية')).toBeNull()
    expect(host.querySelector('[data-testid="adjust-preview"]')).toBeNull()
  })

  it('sends a delivery that was not recorded to the receipt, never to a settlement', async () => {
    await mount(view(-2, () => Promise.resolve(ok)))
    pick('بضاعة وصلت وما اتسجّلتش')
    expect(links()).toEqual(['/issue/b7', '/receive/d1', '/receive'])
    expect(host.textContent).toContain('هتتحسب مرتين')
    expect(host.textContent).toContain('4 في الفاتورة ولسه ما اتعدّش')
    expect(host.textContent).not.toContain('ما اتحمّلتش')
    expect(field('الكمية')).toBeNull()
  })

  it('names the batches for a wrong issue, and takes a return by hand too', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    await mount(view(-2, onSave))
    pick('صرف اتسجّل غلط')
    expect(links()).toEqual(['/issue/b7', '/issue/b7', '/items/SCR-01'])
    expect(host.textContent).toContain('لسه برّه منها 3')
    expect(host.textContent).toContain('دفعة 7 · كريم')
    expect(host.querySelector('[data-testid="adjust-preview"]')).toBeNull()
    pick('حاجة رجعت وما اتسجّلتش')
    expect(host.textContent).not.toContain('نوع الحركة')
    type(field('الكمية'), '2')
    type(field('السبب'), 'رجع من المندوب')
    click(save('سجّل المرتجع'))
    await flush()
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'return', qty: 2 }))
  })

  it('settles to what is on the shelf, not to zero', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    await mount(view(-2, onSave))
    pick(COUNT)
    expect(host.textContent).toContain('اعتمده الأول')
    expect(save('سجّل التسوية')?.disabled).toBe(true)
    expect(host.querySelector('[aria-label="لسه ناقص"]')).toBeNull()
    type(field(SHELF), 'x')
    expect(host.querySelector('[aria-label="لسه ناقص"]')).not.toBeNull()
    expect(save('سجّل التسوية')?.disabled).toBe(true)
    type(field(SHELF), '٣')
    expect(host.querySelector('[data-testid="adjust-preview"]')?.textContent).toContain(
      'الرصيد بعد الحركة 3',
    )
    type(field('ملاحظة (اختياري)'), 'مقاس قريب')
    click(save('سجّل التسوية'))
    await flush()
    expect(onSave).toHaveBeenCalledWith({
      kind: 'adjust',
      itemCode: 'SCR-01',
      qty: 5,
      batchNo: null,
      expiry: null,
      priceMinor: 1250,
      reason: 'عدّ الرف: 3 · مقاس قريب',
      businessDate: TODAY,
    })
    expect(host.querySelector('[data-testid="adjust-done"]')?.textContent).toContain('تسوية +5')
    expect(save('سجّل التسوية')).toBeNull()
  })

  it('takes an empty shelf as a count of 0', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    await mount(view(-2, onSave))
    pick(COUNT)
    type(field(SHELF), '0')
    click(save('سجّل التسوية'))
    await flush()
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ qty: 2, reason: 'عدّ الرف: 0' }))
  })

  it('asks for a new count when the balance moves while the number waits', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    await mount(view(-2, onSave))
    pick(COUNT)
    type(field(SHELF), '3')
    await mount(view(-5, onSave, { trail: { ...TRAIL, moves: 5 } }))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('عدّ تاني')
    expect(field(SHELF)?.value).toBe('')
    expect(save('سجّل التسوية')?.disabled).toBe(true)
    type(field(SHELF), '3')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    // Two movements that cancel out leave the balance as it was, and the shelf maybe not.
    await mount(view(-5, onSave, { trail: { ...TRAIL, moves: 7 } }))
    expect(save('سجّل التسوية')?.disabled).toBe(true)
    type(field(SHELF), '0')
    click(save('سجّل التسوية'))
    await flush()
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ qty: 5 }))
  })

  it('says so when the balance came right by itself, and opens as usual', async () => {
    await mount(view(-2, () => Promise.resolve(ok)))
    pick(COUNT)
    type(field(SHELF), '3')
    await mount(view(4, () => Promise.resolve(ok)))
    expect(host.querySelector('[role="status"]')?.textContent).toContain('ومبقاش بالسالب')
    expect(field('الكمية')?.value).toBe('')
  })

  it('sends a wrong receipt to its cancel, or to a count of the shelf', async () => {
    await mount(view(-2, () => Promise.resolve(ok)))
    pick('استلام اتسجّل غلط')
    expect(host.textContent).toContain('الأمل · إذن 55')
    expect(links()).toEqual(['/issue/b7', '/receive/r1', '/documents'])
    click(buttonByText(host, 'عدّ الرف وسوّي الرصيد'))
    expect(field(SHELF)).not.toBeNull()
  })

  it('leaves no dead end when nothing is known of the item', async () => {
    const none = { crossed: null, deliveries: [], receipts: [], batches: [], moves: 0 }
    await mount(view(-1, vi.fn(), { trail: none, draftsKnown: false }))
    pick('استلام اتسجّل غلط')
    expect(host.textContent).toContain('مفيش استلام معتمد')
    pick('حاجة رجعت وما اتسجّلتش')
    expect(field('الكمية')).not.toBeNull()
    pick('صرف اتسجّل غلط')
    expect(host.textContent).toContain('مفيش دفعة صرف تتصلّح هنا')
    click(buttonByText(host, 'عدّ الرف وسوّي الرصيد'))
    expect(field(SHELF)).not.toBeNull()
    expect(host.textContent).toContain('مسودات الاستلام لسه ما اتحمّلتش')
  })

  it('forgets an error and what was typed when the answer changes', async () => {
    await mount(view(-2, () => Promise.reject(new Error('x'))))
    pick('حاجة رجعت وما اتسجّلتش')
    type(field('الكمية'), '2')
    type(field('السبب'), 'رجع')
    click(save('سجّل المرتجع'))
    await flush()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    pick(COUNT)
    expect(host.querySelector('[role="alert"]')).toBeNull()
    pick('حاجة رجعت وما اتسجّلتش')
    expect(field('الكمية')?.value).toBe('')
  })

  it('keeps save off until there is a quantity and a reason', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    await mount(view(5, onSave))
    expect(save('سجّل المرتجع')?.disabled).toBe(true)
    type(field('الكمية'), '2')
    expect(save('سجّل المرتجع')?.disabled).toBe(true)
    type(field('السبب'), 'رجع من المندوب')
    expect(save('سجّل المرتجع')?.disabled).toBe(false)
    click(save('سجّل المرتجع'))
    await flush()
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'return', qty: 2 }))
  })

  it('shows what is missing once a reason is typed', async () => {
    await mount(view(5, () => Promise.resolve(ok)))
    type(field('السبب'), 'جرد')
    expect(host.querySelector('[aria-label="لسه ناقص"]')?.textContent).toContain('كمية')
  })

  it('says so when the movement is refused or cannot be saved', async () => {
    const refused: ManualAttempt = {
      ok: false,
      problems: [{ code: 'reason', message: 'اكتب السبب.' }],
    }
    await mount(view(5, () => Promise.resolve(refused)))
    type(field('الكمية'), '1')
    type(field('السبب'), 'x')
    click(save('سجّل المرتجع'))
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('اكتب السبب')
    expect(save('سجّل المرتجع')).not.toBeNull()
  })

  it('asks before it takes the balance below zero, and only then', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    const sheet = () => document.querySelector('[data-state="open"] [data-testid="below-zero"]')
    await mount(view(48, onSave))
    pick('تسوية (زيادة أو نقص)')
    pick('نقص من الرصيد')
    type(field('الكمية'), '60')
    type(field('السبب'), 'تالف')
    click(save('سجّل التسوية'))
    expect(onSave).not.toHaveBeenCalled()
    expect(sheet()?.textContent).toContain('48')
    expect(sheet()?.textContent).toContain('-12')
    click(buttonByText(sheet()!, 'ارجع'))
    expect(sheet()).toBeNull()
    expect(field('الكمية')?.value).toBe('60')

    click(save('سجّل التسوية'))
    // Tapped twice: the closing sheet still has its button.
    const sure = buttonByText(sheet()!, 'الرقم صح')!
    click(sure)
    click(sure)
    await flush()
    expect(document.documentElement.dataset.unsaved).toBeUndefined()
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ qty: -60 }))
  })

  it('saves at once what leaves nothing or more on the shelf', async () => {
    const onSave = vi.fn(() => Promise.resolve(ok))
    await mount(view(48, onSave))
    pick('تسوية (زيادة أو نقص)')
    pick('نقص من الرصيد')
    type(field('الكمية'), '48')
    type(field('السبب'), 'تالف')
    click(save('سجّل التسوية'))
    await flush()
    expect(onSave).toHaveBeenCalledOnce()
  })

  it('keeps what is typed when the item is left and opened again', async () => {
    await mount(view(5, () => Promise.resolve(ok)))
    type(field('الكمية'), '2')
    act(() => root.unmount())
    root = createRoot(host)
    await mount(view(5, () => Promise.resolve(ok)))
    expect(field('الكمية')?.value).toBe('2')
    expect(host.querySelector('[data-testid="kept-form"]')).not.toBeNull()
  })

  it('offers the quick reasons of the kind', async () => {
    await mount(view(5, () => Promise.resolve(ok)))
    click(buttonByText(host, 'رجع من المندوب'))
    expect(field('السبب')?.value).toBe('رجع من المندوب')
  })
})

describe('correcting a refused movement', () => {
  const movement = {
    type: 'تسوية',
    itemCode: 'SCR-01',
    qty: -2,
    businessDate: '2026-10-09',
    reason: 'تالف',
  }
  const open = (status: string) => {
    const entry = { kind: 'manual', movements: [movement] }
    mocks.rows = [{ id: 'm1', kind: 'entry', status, error: 'x', payload: { id: 'm1', entry } }]
    return act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/items/SCR-01/adjust?fix=m1']}>
          <Routes>
            <Route path="/items/:code/adjust" element={<Adjust />} />
          </Routes>
        </MemoryRouter>,
      ),
    )
  }

  it('opens the form with it, and saves it under its own id', async () => {
    mocks.post.mockResolvedValue(ok)
    await open('failed')
    await flush()
    expect(field('الكمية')?.value).toBe('2')
    expect(field('السبب')?.value).toBe('تالف')
    type(field('الكمية'), '3')
    click(save('سجّل التسوية'))
    await flush()
    expect(mocks.post).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'm1',
        form: expect.objectContaining({ qty: -3, businessDate: '2026-10-09' }),
      }),
      expect.anything(),
    )
    expect(host.querySelector('[data-testid="adjust-done"]')).not.toBeNull()
  })

  it('offers no form for one that is no longer refused', async () => {
    await open('pending')
    await flush()
    expect(field('الكمية')).toBeNull()
    expect(host.textContent).toContain('مش محتاجة تصليح')
  })
})
