import type { MovementRow } from '../../../src/domain/entry'
import { mov } from '../../helpers/exportFixtures'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostResult } from '../../../src/data/posting'
import type { ReceiptDraft } from '../../../src/domain/receipt'
import { ReceiptReview, type SealInfo } from '../../../src/ui/screens/ReceiptReview'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import {
  draftWith,
  goodLine,
  item,
  ITEM_A,
  ITEM_B,
  ITEMS,
  TODAY,
} from '../../helpers/receiptFixtures'
import { unresolvedLine } from '../../../src/domain/receiptEdit'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let latest: ReceiptDraft
let mounts = 0
const onBack = vi.fn()

interface Opts {
  readonly existing?: {
    id: string
    deliveryNo: string
    supplier: string
    status: 'draft' | 'posted' | 'cancelled'
  }[]
  readonly sealed?: SealInfo | null
  readonly onPost?: () => Promise<PostResult>
  readonly items?: typeof ITEMS
  readonly movements?: readonly MovementRow[]
}

const okResult = (): PostResult => ({ ok: true, warnings: [], committed: Promise.resolve('acked') })

function Harness({ initial, opts }: { initial: ReceiptDraft; opts: Opts }) {
  const [draft, setDraft] = useState(initial)
  return (
    <ReceiptReview
      draft={draft}
      items={opts.items ?? ITEMS}
      existing={opts.existing ?? []}
      selfId="self"
      today={TODAY}
      movements={opts.movements ?? []}
      sealed={opts.sealed ?? null}
      onChange={(d) => {
        latest = d
        setDraft(d)
      }}
      onBack={onBack}
      onPost={opts.onPost ?? (() => Promise.resolve(okResult()))}
    />
  )
}

async function mount(initial: ReceiptDraft, opts: Opts = {}) {
  latest = initial
  await act(async () => {
    root.render(<Harness key={++mounts} initial={initial} opts={opts} />)
  })
  await flush()
}

const post = () => buttonByText(host, 'اعتماد')
const sheet = () => host.querySelector('[data-testid="confirm-post"]')
const confirm = () => buttonByText(sheet() ?? host, 'اعتمد الإذن')
/** اعتماد, then the confirm sheet's violet button. */
const postAndConfirm = () => {
  click(post())
  click(confirm())
}

beforeEach(() => {
  vi.useFakeTimers()
  onBack.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

describe('ReceiptReview: the double-count table', () => {
  it('shows invoiced against counted, and marks a difference', async () => {
    await mount(
      draftWith([goodLine(1, ITEM_A), goodLine(2, ITEM_B, { invoicedQty: 50, countedQty: 48 })]),
    )
    const heads = [...host.querySelectorAll('th')].map((h) => h.textContent)
    expect(heads.slice(0, 3)).toEqual(['صنف', 'الفاتورة', 'اتعدّ'])
    const dots = [...host.querySelectorAll('tbody [role="img"]')].map((d) =>
      d.getAttribute('aria-label'),
    )
    expect(dots).toEqual(['مطابق', 'ناقص أو زائد'])
    const rows = host.querySelectorAll('tbody tr')
    expect(rows[1]?.textContent).toContain('50')
    expect(rows[1]?.textContent).toContain('48')
  })

  it('shows a price change next to its line', async () => {
    await mount(draftWith([goodLine(1, ITEM_A, { priceMinor: 1400, prevPriceMinor: 1250 })]))
    expect(host.textContent).toContain('14.00')
    expect(host.textContent).toContain('12.50')
  })

  it('summarises pieces, lines and price updates', async () => {
    await mount(
      draftWith([
        goodLine(1, ITEM_A, { priceMinor: 1400, prevPriceMinor: 1250 }),
        goodLine(2, ITEM_B),
      ]),
    )
    const summary = host.querySelector('[data-testid="summary"]')?.textContent ?? ''
    expect(summary).toContain('8')
    expect(summary).toContain('2')
    expect(summary).toContain('1')
  })
})

describe('ReceiptReview: اعتماد is disabled until the review is valid', () => {
  it('a difference needs a reason; saving the reason enables it', async () => {
    await mount(draftWith([goodLine(1, ITEM_B, { invoicedQty: 50, countedQty: 48 })]))
    expect(post()?.disabled).toBe(true)
    expect(host.textContent).toContain('اكتب سبب الفرق')
    click(buttonByText(host, 'اكتب سبب الفرق'))
    const dialog = host.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain('2')
    type(dialog.querySelector('input'), 'ناقص من المورد')
    click(buttonByText(dialog, 'حفظ السبب'))
    expect(latest.lines[0]?.diffReason).toBe('ناقص من المورد')
    expect(post()?.disabled).toBe(false)
  })

  it('quick reasons fill the field', async () => {
    await mount(draftWith([goodLine(1, ITEM_B, { invoicedQty: 50, countedQty: 48 })]))
    click(buttonByText(host, 'اكتب سبب الفرق'))
    const dialog = host.querySelector('[role="dialog"]')!
    click(buttonByText(dialog, 'ناقص من المورد'))
    click(buttonByText(dialog, 'حفظ السبب'))
    expect(latest.lines[0]?.diffReason).toBe('ناقص من المورد')
  })

  it('an unknown GTIN blocks, and the resolver links it to the chosen item', async () => {
    const line = { ...unresolvedLine(1, '6221234567891', {}), invoicedQty: 1, countedQty: 1 }
    await mount(draftWith([line]))
    expect(host.textContent).toContain('6221234567891')
    expect(post()?.disabled).toBe(true)
    click(buttonByText(host, 'اختار الصنف'))
    const dialog = host.querySelector('[role="dialog"]')!
    type(dialog.querySelector('input'), 'باء')
    click(buttonByText(dialog, 'صنف تجريبي باء'))
    expect(latest.lines[0]).toMatchObject({ itemCode: 'AAA-02', scannedGtin: '6221234567891' })
    expect(post()?.disabled).toBe(false)
  })

  it('an expired batch is flagged but does not block posting; a note is optional', async () => {
    await mount(draftWith([goodLine(1, ITEM_A, { expiry: '2026-01' })]))
    expect(host.textContent).toContain('الصلاحية منتهية')
    expect(post()?.disabled).toBe(false)
    click(buttonByText(host, 'أضف ملاحظة'))
    const dialog = host.querySelector('[role="dialog"]')!
    type(dialog.querySelector('input'), 'تعويض')
    click(buttonByText(dialog, 'حفظ السبب'))
    expect(latest.lines[0]?.expiredReason).toBe('تعويض')
  })

  it('a delivery note that already has a receipt blocks, and says so', async () => {
    await mount(draftWith([goodLine(1, ITEM_A)]), {
      existing: [
        { id: 'old', deliveryNo: '19808953', supplier: 'المركز الدولي', status: 'posted' },
      ],
    })
    expect(post()?.disabled).toBe(true)
    expect(host.textContent).toContain('متسجّل قبل كده')
  })

  it('the same number of another company is posted once that is accepted', async () => {
    await mount(draftWith([goodLine(1, ITEM_A)]), {
      existing: [{ id: 'old', deliveryNo: '19808953', supplier: 'شركة ص', status: 'posted' }],
    })
    expect(host.textContent).toContain('متسجّل قبل كده (شركة ص)')
    expect(post()?.disabled).toBe(true)
    click(host.querySelector('input[type="checkbox"]'))
    expect(post()?.disabled).toBe(false)
  })

  it('a receipt that arrives while the confirm sheet is open closes it', async () => {
    const initial = draftWith([goodLine(1, ITEM_A)])
    const onPost = vi.fn(() => Promise.resolve(okResult()))
    await mount(initial, { onPost })
    click(post())
    expect(confirm()).toBeTruthy()
    const existing: Opts['existing'] = [
      { id: 'old', deliveryNo: '19808953', supplier: 'شركة ص', status: 'posted' },
    ]
    act(() => root.render(<Harness key={mounts} initial={initial} opts={{ existing, onPost }} />))
    click(confirm()) // still on its way out
    expect(onPost).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(500))
    expect(sheet()).toBeNull()
    expect(host.textContent).toContain('متسجّل قبل كده (شركة ص)')
    expect(post()?.disabled).toBe(true)
  })

  it('a clean receipt can be posted', async () => {
    await mount(draftWith([goodLine(1, ITEM_A), goodLine(2, ITEM_B)]))
    expect(post()?.disabled).toBe(false)
  })

  it('back goes to the counting screen', async () => {
    await mount(draftWith([goodLine(1, ITEM_A)]))
    click(buttonByText(host, 'ارجع للعدّ'))
    expect(onBack).toHaveBeenCalledOnce()
  })
})

describe('ReceiptReview: GTIN warnings come before posting (FR-033)', () => {
  const held = item('ZZZ-01', { gtins: ['6001234567899'] })
  const line = () => ({
    ...goodLine(1, ITEM_B),
    scannedGtin: '6001234567899',
  })

  it('a GTIN held by another item is warned about and must be acknowledged', async () => {
    await mount(draftWith([line()]), { items: [...ITEMS, held] })
    expect(host.textContent).toContain('مربوط بصنف تاني')
    expect(post()?.disabled).toBe(true)
    click(host.querySelector('input[type="checkbox"]'))
    expect(post()?.disabled).toBe(false)
  })
})

describe('ReceiptReview: a price of zero', () => {
  it('is warned about and must be acknowledged before posting', async () => {
    await mount(draftWith([goodLine(1, ITEM_A, { priceMinor: 0 })]))
    expect(host.textContent).toContain('السعر صفر')
    expect(post()?.disabled).toBe(true)
    click(host.querySelector('input[type="checkbox"]'))
    expect(post()?.disabled).toBe(false)
  })
})

describe('ReceiptReview: accepting the warnings', () => {
  it('a warning that appears after the tick has to be accepted too', async () => {
    const unknown = {
      ...unresolvedLine(2, '6221234567891', {}),
      invoicedQty: 1,
      countedQty: 1,
    }
    const free = item('AAA-09', { nameAr: 'صنف من غير سعر', priceMinor: 0 })
    await mount(draftWith([goodLine(1, ITEM_A, { priceMinor: 0 }), unknown]), {
      items: [...ITEMS, free],
    })
    click(host.querySelector('input[type="checkbox"]'))
    click(buttonByText(host, 'اختار الصنف'))
    const dialog = host.querySelector('[role="dialog"]')!
    type(dialog.querySelector('input'), 'من غير سعر')
    click(buttonByText(dialog, 'صنف من غير سعر'))
    expect(latest.lines[1]).toMatchObject({ itemCode: 'AAA-09', priceMinor: 0 })
    expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false)
    expect(post()?.disabled).toBe(true)
    click(host.querySelector('input[type="checkbox"]'))
    expect(post()?.disabled).toBe(false)
  })
})

describe('ReceiptReview: posting', () => {
  it('posts, then shows the seal with the date and the delivery number', async () => {
    const onPost = vi.fn(() => Promise.resolve(okResult()))
    await mount(draftWith([goodLine(1, ITEM_A)]), { onPost })
    expect(host.querySelector('svg[aria-label*="معتمد"]')).toBeNull()
    postAndConfirm()
    await flush()
    expect(onPost).toHaveBeenCalledOnce()
    const seal = host.querySelector('svg[aria-label*="معتمد"]')
    expect(seal?.getAttribute('aria-label')).toContain('12/10/2026')
    expect(seal?.getAttribute('aria-label')).toContain('19808953')
    expect(post()).toBeNull()
  })

  it('does not post twice on a double tap', async () => {
    let finish: (r: PostResult) => void = () => undefined
    const onPost = vi.fn(() => new Promise<PostResult>((res) => (finish = res)))
    await mount(draftWith([goodLine(1, ITEM_A)]), { onPost })
    postAndConfirm()
    expect(post()?.disabled).toBe(true)
    expect(confirm()?.disabled).toBe(true)
    click(confirm())
    expect(onPost).toHaveBeenCalledOnce()
    finish(okResult())
    await flush()
  })

  it('shows what is wrong when the post is refused, and stays editable', async () => {
    const onPost = vi.fn(() =>
      Promise.resolve({
        ok: false,
        issues: [{ code: 'duplicate-delivery', message: 'رقم الإذن 1 متسجّل قبل كده' }],
      } as PostResult),
    )
    await mount(draftWith([goodLine(1, ITEM_A)]), { onPost })
    postAndConfirm()
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('متسجّل قبل كده')
    expect(host.querySelector('svg[aria-label*="معتمد"]')).toBeNull()
  })

  it('shows an error when posting throws', async () => {
    const onPost = vi.fn(() => Promise.reject(new Error('offline storage blocked')))
    await mount(draftWith([goodLine(1, ITEM_A)]), { onPost })
    postAndConfirm()
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('ما قدرناش')
  })
})

describe('ReceiptReview: a receipt that is already posted', () => {
  it('is read-only with the seal and no way to post or edit', async () => {
    await mount(draftWith([goodLine(1, ITEM_A, { diffReason: null })]), {
      sealed: { variant: 'posted', day: '2026-10-11' },
    })
    expect(host.querySelector('svg[aria-label*="معتمد 11/10/2026"]')).not.toBeNull()
    expect(post()).toBeNull()
    expect(buttonByText(host, 'ارجع للعدّ')).toBeNull()
    // Only a photo of the invoice can still be added.
    expect(host.querySelectorAll('input:not([type=file])')).toHaveLength(0)
  })

  it('shows the cancelled seal for a cancelled receipt', async () => {
    await mount(draftWith([goodLine(1, ITEM_A)]), {
      sealed: { variant: 'cancelled', day: '2026-10-11' },
    })
    expect(host.querySelector('svg[aria-label*="ملغي"]')).not.toBeNull()
  })
})

describe('ReceiptReview: posting asks once more', () => {
  it('اعتماد opens a sheet that restates lines, pieces and value; nothing is posted yet', async () => {
    const onPost = vi.fn(() => Promise.resolve(okResult()))
    await mount(draftWith([goodLine(1, ITEM_A), goodLine(2, ITEM_B, { countedQty: 4 })]), {
      onPost,
    })
    click(post())
    const text = sheet()?.textContent ?? ''
    expect(text).toContain('سطور2') // 2 lines
    expect(text).toContain('قطعة8') // 4 + 4 pieces
    expect(text).toContain('82.00') // 4 x 12.50 + 4 x 8.00
    expect(onPost).not.toHaveBeenCalled()
  })

  it('backing out of the sheet posts nothing and keeps the review', async () => {
    const onPost = vi.fn(() => Promise.resolve(okResult()))
    await mount(draftWith([goodLine(1, ITEM_A)]), { onPost })
    click(post())
    click(buttonByText(sheet()!, 'ارجع للمراجعة'))
    act(() => void vi.advanceTimersByTime(500))
    expect(sheet()).toBeNull()
    expect(onPost).not.toHaveBeenCalled()
    expect(post()?.disabled).toBe(false)
  })

  it('shows the step indicator: المراجعة, then الاعتماد once posted', async () => {
    await mount(draftWith([goodLine(1, ITEM_A)]))
    const current = () => host.querySelector('[aria-current="step"]')?.textContent
    expect(current()).toBe('المراجعة')
    postAndConfirm()
    await flush()
    expect(current()).toBe('الاعتماد')
  })
})

describe('ReceiptReview: after posting', () => {
  it('offers to print the receipt, start a new one, or go home', async () => {
    const onPrint = vi.fn(() => Promise.resolve())
    const onNew = vi.fn()
    const onFinish = vi.fn()
    latest = draftWith([goodLine(1, ITEM_A)])
    await act(async () => {
      root.render(
        <ReceiptReview
          draft={latest}
          items={ITEMS}
          existing={[]}
          selfId="self"
          today={TODAY}
          movements={[]}
          sealed={null}
          onChange={() => undefined}
          onBack={onBack}
          onPost={() => Promise.resolve(okResult())}
          onPrint={onPrint}
          paper={<p>الورقة</p>}
          onNew={onNew}
          onFinish={onFinish}
        />,
      )
    })
    postAndConfirm()
    await flush()
    const done = host.querySelector('[data-testid="posted"]')!
    expect(done.textContent).toContain('الإذن اتعتمد')
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    click(buttonByText(host, 'اطبع الإذن'))
    expect(print).toHaveBeenCalledOnce()
    expect(onPrint).not.toHaveBeenCalled()
    print.mockRestore()
    click(buttonByText(host, 'نزّل ملف إكسيل'))
    await flush()
    expect(onPrint).toHaveBeenCalledOnce()
    click(buttonByText(host, 'استلام جديد'))
    expect(onNew).toHaveBeenCalledOnce()
    click(buttonByText(host, 'الرئيسية'))
    expect(onFinish).toHaveBeenCalledOnce()
    expect(post()).toBeNull()
  })
})

describe('ReceiptReview: a number far from the usual', () => {
  const came = (id: string, qty: number) =>
    mov({ id: `${id}-L1`, itemCode: ITEM_A.code, qty, source: { kind: 'receipt', id } })

  it('asks about the pieces and about the price, and posts once accepted', async () => {
    const typo = goodLine(1, ITEM_A, { invoicedQty: 200, countedQty: 200, priceMinor: 12_500 })
    await mount(draftWith([typo]), { movements: [came('a', 20), came('b', 10)] })
    expect(host.textContent).toContain('200 قطعة، وأكبر استلام قبل كده للصنف ده 20')
    expect(host.textContent).toContain('السعر 125.00 ج بعيد عن اللي قبله (12.50 ج)')
    expect(post()?.disabled).toBe(true)
    click(host.querySelector('input[type="checkbox"]'))
    expect(post()?.disabled).toBe(false)
  })
})
