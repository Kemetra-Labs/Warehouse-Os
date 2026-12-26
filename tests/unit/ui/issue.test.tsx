import type { MovementRow } from '../../../src/domain/entry'
import { mov } from '../../helpers/exportFixtures'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IssuePostResult } from '../../../src/data/posting'
import { toDraftDoc, type IssueDraft } from '../../../src/domain/issue'
import { addRequested, addSubstitute } from '../../../src/domain/issueEdit'
import { Issue } from '../../../src/ui/screens/Issue'
import type { KitsControl } from '../../../src/ui/screens/KitsSheet'
import type { SealedBatch } from '../../../src/ui/screens/useIssueLoad'
import {
  buttonByText,
  click,
  flush,
  inputByLabel,
  press,
  readBarcode,
  submit,
  type,
} from '../../helpers/dom'
import { ean, fakeScanSource, qr } from '../../helpers/fakeScanSource'
import { draftOf, priced, stockOf, TODAY } from '../../helpers/issueFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NAL_01 = priced('NAL-01', 289_570, { page: 8, nameAr: 'نخاعي للفخذ', category: 'نخاعي' })
const NAL_07 = priced('NAL-07', 289_570, { page: 7, nameAr: 'نخاعي للساق', category: 'نخاعي' })
const NAL_11 = priced('NAL-11', 506_413, { page: 6, nameAr: 'نخاعي متعدد', category: 'نخاعي' })
const SCR_01 = priced('SCR-01', 120_000, {
  page: 10,
  nameAr: 'مسمار قشري',
  category: 'مسامير',
  gtins: ['6221234567894'],
})
const DHS_01 = priced('DHS-01', 289_000, { page: 12, nameAr: 'طقم DHS', category: 'DHS' })
const TWO_01 = priced('TWO-01', 1_000, { page: 20, nameAr: 'صنف بتشغيلتين', category: 'تانية' })
const OLD_01 = priced('OLD-01', 1_000, { page: 30, nameAr: 'صنف موقوف', active: false })
const ITEMS = [NAL_01, NAL_07, NAL_11, SCR_01, DHS_01, TWO_01, OLD_01]

const stock = stockOf([
  { code: 'NAL-01', qty: 4, batchNo: 'N1', expiry: '2028-01' },
  { code: 'NAL-07', qty: 3, batchNo: 'N7', expiry: '2028-02' },
  { code: 'NAL-11', qty: 9, batchNo: 'N11', expiry: '2028-03' },
  { code: 'SCR-01', qty: 30, batchNo: 'S1', expiry: '2029-01' },
  { code: 'DHS-01', qty: 2, batchNo: 'D1', expiry: '2029-02' },
  { code: 'TWO-01', qty: 5, batchNo: 'T1', expiry: '2027-01' },
  { code: 'TWO-01', qty: 5, batchNo: 'T2', expiry: '2029-01' },
  { code: 'OLD-01', qty: 5 },
])

let host: HTMLDivElement
let root: Root
let latest: IssueDraft
let mounts = 0
let camera = fakeScanSource()
const onPost = vi.fn<(draft: IssueDraft) => Promise<IssuePostResult>>()
const onFinish = vi.fn()
const onExit = vi.fn()
const onNewBatch = vi.fn()

function Harness(props: {
  initial: IssueDraft
  sealed?: SealedBatch | null
  duplicateNumber?: boolean
  movements?: readonly MovementRow[]
  kits?: KitsControl
}) {
  const [draft, setDraft] = useState(props.initial)
  return (
    <Issue
      draft={draft}
      items={ITEMS}
      stock={stock}
      today={TODAY}
      sealed={props.sealed ?? null}
      duplicateNumber={props.duplicateNumber}
      movements={props.movements ?? []}
      kits={props.kits}
      scanSource={camera.source}
      onChange={(d) => {
        latest = d
        setDraft(d)
      }}
      onPost={onPost}
      onExit={props.sealed ? undefined : onExit}
      onFinish={onFinish}
      onNewBatch={onNewBatch}
    />
  )
}

async function mount(
  initial: IssueDraft = draftOf({ rep: '', permits: [] }),
  sealed?: SealedBatch,
  duplicateNumber = false,
  movements?: readonly MovementRow[],
) {
  latest = initial
  await act(async () => {
    root.render(
      <Harness
        key={++mounts}
        initial={initial}
        sealed={sealed}
        duplicateNumber={duplicateNumber}
        movements={movements}
      />,
    )
  })
  await flush()
}

/** The newest sheet: a sheet that was just closed stays in the DOM until its exit animation ends. */
const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? null
const sheetButton = (text: string) => buttonByText(dialog() ?? document.body, text)
// Not by a part of its text: "تراجع" beside it holds the same letters.
const reviewButton = () =>
  [...host.querySelectorAll<HTMLButtonElement>('footer button')].find((b) =>
    b.textContent.startsWith('راجع'),
  ) ?? null
const postButton = () => buttonByText(host.querySelector('footer') ?? host, 'اعتماد')
const currentStep = () => host.querySelector('[aria-current="step"]')?.textContent ?? ''
const cards = () => [...host.querySelectorAll('[data-testid="issue-item"]')]
const card = (name: string) =>
  host.querySelector(`[data-testid="issue-item"][aria-label="${name}"]`)
const qtyOf = (name: string) => inputByLabel(card(name)!, 'الكمية المطلوبة')
const box = () => host.querySelector('[role="search"] input')
const search = (text: string) => {
  type(box(), text)
  submit(host.querySelector('[role="search"]'))
}
const rows = () => [...host.querySelectorAll('tbody tr')]
const rowText = (i: number) => rows()[i]?.textContent ?? ''
const toReview = () => click(reviewButton())

/** 6 of NAL-01 against 4 in stock, a rep and a permit: ready but for the missing 2. */
const shortDraft = () =>
  addRequested(draftOf({ rep: 'إيجي فيكس', permits: ['1001'] }), NAL_01, 6, stock)
/** The short draft with 2 of NAL-07 standing in for the missing NAL-01. */
const coveredDraft = () => addSubstitute(shortDraft(), 'NAL-01', 'NAL-07', 2, stock)

beforeEach(() => {
  vi.useFakeTimers()
  camera = fakeScanSource()
  onPost.mockReset()
  onFinish.mockClear()
  onExit.mockClear()
  onNewBatch.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

describe('Issue: the task bar', () => {
  it('names the batch and shows the four steps, starting on the representative', async () => {
    await mount()
    expect(host.querySelector('h1')?.textContent).toBe('صرف · دفعة 14')
    const steps = [...host.querySelectorAll('ol[aria-label="خطوات الصرف"] li')]
    expect(steps.map((s) => s.textContent)).toEqual(['المندوب', 'الأصناف', 'المراجعة', 'الاعتماد'])
    expect(currentStep()).toBe('المندوب')
  })

  it('a batch that has its details opens on the items step', async () => {
    await mount(shortDraft())
    expect(currentStep()).toBe('الأصناف')
    expect(currentStep()).not.toContain('خلصت')
    expect(
      host.querySelector('[aria-current="step"]')?.previousElementSibling?.textContent,
    ).toContain('خلصت')
  })

  it('✕ leaves; a draft with something in it says it was kept', async () => {
    await mount()
    expect(host.textContent).not.toContain('اتحفظت')
    click(host.querySelector('button[aria-label="خروج"]'))
    expect(onExit).toHaveBeenCalledOnce()
    await mount(shortDraft())
    expect(host.textContent).toContain('اتحفظت')
    expect(host.querySelector('button[aria-label="خروج، واللي كتبته اتحفظ كمسودة"]')).not.toBeNull()
  })
})

describe('Issue: step 1, the representative and the permits', () => {
  const details = () => host.querySelector('[data-testid="batch-details"]')!
  const permitBox = () => inputByLabel(details(), 'رقم إذن المريض (أرقام بس)')
  const chips = () =>
    [...details().querySelectorAll('ul[aria-label="أرقام الأذون"] li')].map((c) => c.textContent)

  it('takes the representative name', async () => {
    await mount()
    type(inputByLabel(details(), 'اسم المندوب'), 'إيجي فيكس')
    expect(latest.rep).toBe('إيجي فيكس')
  })

  it('adds permit numbers as chips, digits only, and removes them', async () => {
    await mount()
    type(permitBox(), '1001')
    submit(permitBox()!.closest('form'))
    type(permitBox(), '١٠٠٢') // Arabic-Indic digits are read as digits
    submit(permitBox()!.closest('form'))
    expect(latest.permits).toEqual(['1001', '1002'])
    expect(chips()).toEqual(['1001', '1002'])
    expect(permitBox()?.value).toBe('')
    click(details().querySelector('button[aria-label="مسح الإذن 1001"]'))
    expect(latest.permits).toEqual(['1002'])
  })

  it('refuses a permit that is not all digits, and says why', async () => {
    await mount()
    type(permitBox(), '12x')
    expect(buttonByText(details(), 'إضافة إذن')?.disabled).toBe(true)
    expect(details().querySelector('[role="alert"]')?.textContent).toContain(
      'رقم الإذن لازم يكون أرقام بس',
    )
  })

  it('تمام adds a typed permit and folds the step into the task bar', async () => {
    await mount(draftOf({ rep: 'إيجي فيكس', permits: ['1001'] }))
    click(buttonByText(details(), 'تعديل'))
    expect(currentStep()).toBe('المندوب')
    type(permitBox(), '1002')
    click(buttonByText(details(), 'تمام'))
    expect(latest.permits).toEqual(['1001', '1002'])
    expect(permitBox()).toBeNull()
    expect(details().textContent).toContain('إيجي فيكس')
    expect(details().textContent).toContain('2 إذن')
    expect(details().textContent).toContain('1001, 1002')
    expect(currentStep()).toBe('الأصناف')
  })

  it('stays open, keeping the text, when the typed permit is not a number', async () => {
    await mount(draftOf({ rep: 'إيجي فيكس', permits: ['1001'] }))
    click(buttonByText(details(), 'تعديل'))
    type(permitBox(), '12x')
    click(buttonByText(details(), 'تمام'))
    expect(latest.permits).toEqual(['1001'])
    expect(permitBox()?.value).toBe('12x')
  })

  it('marks a missing representative in the summary', async () => {
    await mount(addRequested(draftOf({ rep: '', permits: [] }), SCR_01, 1, stock))
    expect(details().textContent).toContain('من غير مندوب')
  })
})

describe('Issue: step 2, adding items', () => {
  it('a typed page number puts the item on the batch with one piece', async () => {
    await mount()
    search('10')
    expect(latest.requested).toEqual([{ itemCode: 'SCR-01', qty: 1, priceMinor: 120_000 }])
    expect(cards()).toHaveLength(1)
    expect(qtyOf('مسمار قشري')?.value).toBe('1')
    expect(card('مسمار قشري')?.textContent).toContain('الرصيد 30')
  })

  it('the same item again (a second permit) adds to its one line (FR-041)', async () => {
    await mount()
    search('10')
    search('8')
    search('10')
    expect(cards()).toHaveLength(2)
    expect(latest.requested.find((r) => r.itemCode === 'SCR-01')?.qty).toBe(2)
    expect(qtyOf('مسمار قشري')?.value).toBe('2')
  })

  it('the stepper counts the quantity; typing a number works too', async () => {
    await mount()
    search('10')
    const c = card('مسمار قشري')!
    click(c.querySelector('button[aria-label="زوّد واحد"]'))
    click(c.querySelector('button[aria-label="زوّد واحد"]'))
    expect(latest.requested[0]?.qty).toBe(3)
    type(qtyOf('مسمار قشري'), '7')
    expect(latest.requested[0]?.qty).toBe(7)
    click(c.querySelector('button[aria-label="نقّص واحد"]'))
    expect(latest.requested[0]?.qty).toBe(6)
    expect(latest.issued[0]?.qty).toBe(6)
  })

  it('a quantity that is not a whole number blocks راجع until it is fixed', async () => {
    await mount(draftOf())
    search('10')
    type(qtyOf('مسمار قشري'), '2.5')
    expect(reviewButton()?.disabled).toBe(true)
    expect(host.querySelector('footer')?.textContent).toContain('كمّل الكمية')
    expect(latest.requested[0]?.qty).toBe(1)
    type(qtyOf('مسمار قشري'), '4')
    expect(reviewButton()?.disabled).toBe(false)
    expect(latest.requested[0]?.qty).toBe(4)
  })

  it('a stopped item is refused, with the reason', async () => {
    await mount()
    search('30')
    expect(host.querySelector('[data-testid="notice"]')?.textContent).toContain('موقوف')
    expect(latest.requested).toEqual([])
  })

  it('says so when nothing matches', async () => {
    await mount()
    search('999')
    const notice = () => host.querySelector('[data-testid="notice"]')?.textContent
    expect(notice()).toContain('(999)')
    type(host.querySelector('input[type="search"]'), 'م')
    expect(notice()).toBeUndefined()
  })

  it('removing an item takes its lines with it', async () => {
    await mount(addRequested(draftOf(), SCR_01, 3, stock))
    click(card('مسمار قشري')!.querySelector('button[aria-expanded]'))
    click(buttonByText(card('مسمار قشري')!, 'امسح الصنف'))
    expect(cards()).toHaveLength(0)
    expect(latest.requested).toEqual([])
    expect(latest.issued).toEqual([])
    expect(reviewButton()?.disabled).toBe(true)
  })

  it('an empty batch cannot go on to the review', async () => {
    await mount()
    expect(reviewButton()?.disabled).toBe(true)
    expect(host.textContent).toContain('ابحث عن صنف')
  })
})

describe('Issue: suggestions while typing', () => {
  const options = () => [...host.querySelectorAll('[role="option"]')]

  it('typing a page shows its items without pressing Enter', async () => {
    await mount()
    type(box(), '10')
    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^مسمار قشريص 10 · SCR-01 · الرصيد -?\d+$/),
    ])
    expect(cards()).toHaveLength(0)
  })

  it('tapping a suggestion adds the item and empties the box', async () => {
    await mount()
    type(box(), 'نخاعي')
    expect(options()).toHaveLength(3)
    click(options()[1] ?? null)
    expect(latest.requested).toEqual([{ itemCode: 'NAL-07', qty: 1, priceMinor: 289_570 }])
    expect((box() as HTMLInputElement).value).toBe('')
    expect(options()).toHaveLength(0)
  })

  it('says so under the box when nothing matches, and Enter still reports it', async () => {
    await mount()
    type(box(), '999')
    expect(options()).toHaveLength(0)
    expect(host.textContent).toContain('مفيش صنف بالرقم أو الاسم ده')
    submit(host.querySelector('[role="search"]'))
    expect(host.querySelector('[data-testid="notice"]')?.textContent).toContain('مفيش صنف')
  })
})

describe('Issue: lines are by item and quantity only', () => {
  it('shows no batch picker, even for an item with several batches', async () => {
    await mount(addRequested(draftOf(), TWO_01, 2, stock))
    expect(host.querySelector('select')).toBeNull()
    expect(latest.issued[0]).toMatchObject({ batchNo: null, expiry: null, qty: 2 })
  })

  it('an item spread over several batches can be issued up to its total', async () => {
    await mount(addRequested(draftOf(), TWO_01, 7, stock))
    expect(card('صنف بتشغيلتين')?.getAttribute('data-state')).toBe('covered')
    expect(latest.issued.map((l) => l.qty)).toEqual([7])
  })
})

describe('Issue: coverage of each item', () => {
  it('a covered item is quiet: one line, nothing to decide', async () => {
    await mount(addRequested(draftOf(), SCR_01, 3, stock))
    const c = card('مسمار قشري')!
    expect(c.getAttribute('data-state')).toBe('covered')
    expect(c.querySelector('p')).toBeNull()
    expect(buttonByText(c, 'بديل')).toBeNull()
  })

  it('at one piece the − takes the item off the batch', async () => {
    await mount(addRequested(draftOf(), SCR_01, 2, stock))
    click(card('مسمار قشري')!.querySelector('button[aria-label="نقّص واحد"]'))
    expect(latest.requested[0]?.qty).toBe(1)
    click(card('مسمار قشري')!.querySelector('button[aria-label="مسح مسمار قشري"]'))
    expect(latest.requested).toEqual([])
  })

  it('a short item shows how many are missing and offers a substitute', async () => {
    await mount(shortDraft())
    const c = card('نخاعي للفخذ')!
    expect(c.getAttribute('data-state')).toBe('short')
    expect(c.textContent).toContain('ناقص 2')
    expect(c.textContent).toContain('اتصرف منه 4')
    expect(buttonByText(c, 'بديل')).not.toBeNull()
  })

  it('a substitute shows under the item it replaces, and can be taken back', async () => {
    await mount(coveredDraft())
    const c = card('نخاعي للفخذ')!
    expect(c.getAttribute('data-state')).toBe('covered')
    const sub = c.querySelector('[data-testid="substitute"]')
    expect(sub?.textContent).toContain('بديل: نخاعي للساق · 2 قطعة')
    click(buttonByText(sub!, 'إلغاء البديل'))
    expect(card('نخاعي للفخذ')?.textContent).toContain('ناقص 2')
    expect(latest.issued.some((l) => l.forItemCode !== null)).toBe(false)
  })
})

describe('Issue: the substitute sheet', () => {
  async function openSheet() {
    await mount(shortDraft())
    click(buttonByText(card('نخاعي للفخذ')!, 'بديل'))
  }

  it('lists same-category substitutes by price, nearest pre-selected, with the difference', async () => {
    await openSheet()
    const options = [...(dialog()?.querySelectorAll('li') ?? [])]
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('نخاعي للساق'),
      expect.stringContaining('نخاعي متعدد'),
    ])
    expect(options[0]?.textContent).toContain('±0')
    expect(options[1]?.textContent).toContain('+75%')
    expect(options[1]?.textContent).toContain('+2,168.43')
    const radios = [...(dialog()?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? [])]
    expect(radios.map((r) => r.checked)).toEqual([true, false])
    expect(dialog()?.textContent).toContain('بديل لـ 2')
  })

  it('the all-categories toggle also lists other categories', async () => {
    await openSheet()
    expect(dialog()?.textContent).not.toContain('طقم DHS')
    click(inputByLabel(dialog()!, 'كل الفئات'))
    expect(dialog()?.textContent).toContain('طقم DHS')
  })

  it('issuing the pre-selected substitute covers the shortage', async () => {
    await openSheet()
    click(sheetButton('صرف 2 بديل'))
    expect(latest.issued.map((l) => [l.itemCode, l.qty, l.forItemCode])).toEqual([
      ['NAL-01', 4, null],
      ['NAL-07', 2, 'NAL-01'],
    ])
    expect(card('نخاعي للفخذ')?.getAttribute('data-state')).toBe('covered')
  })

  it('picking another option issues that one', async () => {
    await openSheet()
    click(dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1] ?? null)
    click(sheetButton('صرف 2 بديل'))
    expect(latest.issued.at(-1)).toMatchObject({
      itemCode: 'NAL-11',
      forItemCode: 'NAL-01',
      qty: 2,
    })
  })
})

describe('Issue: issuing beyond the balance', () => {
  async function chooseNegative() {
    await mount(shortDraft())
    click(buttonByText(card('نخاعي للفخذ')!, 'بديل'))
    click(sheetButton('صرف بالسالب + سبب'))
  }

  it('asks for a reason, and saves nothing without one', async () => {
    await chooseNegative()
    expect(dialog()?.textContent).toContain('سبب الصرف بالسالب')
    expect(dialog()?.textContent).toContain('تسويات معلّقة')
    expect(latest.issued.every((l) => l.negativeReason === null)).toBe(true)
    expect(buttonByText(dialog()!, 'حفظ السبب')?.disabled).toBe(true)
  })

  it('records the reason, covers the shortage and marks the item beyond the balance', async () => {
    await chooseNegative()
    click(sheetButton('حالة مستعجلة'))
    click(sheetButton('حفظ السبب'))
    expect(latest.issued.reduce((s, l) => s + l.qty, 0)).toBe(6)
    expect(latest.issued.every((l) => l.negativeReason === 'حالة مستعجلة')).toBe(true)
    const c = card('نخاعي للفخذ')!
    expect(c.getAttribute('data-state')).toBe('beyond')
    expect(c.textContent).toContain('الصرف أكتر من الرصيد · السبب: حالة مستعجلة')
    expect(buttonByText(c, 'تعديل السبب')).not.toBeNull()
  })

  it('the reason can be changed from the item', async () => {
    await chooseNegative()
    click(sheetButton('حالة مستعجلة'))
    click(sheetButton('حفظ السبب'))
    click(buttonByText(card('نخاعي للفخذ')!, 'تعديل السبب'))
    click(sheetButton('هتتسوّى بعد الجرد'))
    click(sheetButton('حفظ السبب'))
    expect(latest.issued.every((l) => l.negativeReason === 'هتتسوّى بعد الجرد')).toBe(true)
  })
})

describe('Issue: راجع only ever goes to the review', () => {
  it('emptying a quantity to retype it keeps the item, its substitutes, and stays on the items', async () => {
    await mount(coveredDraft())
    for (const unfinished of ['', '0']) {
      type(qtyOf('نخاعي للفخذ'), unfinished)
      expect(latest.requested.map((r) => r.qty)).toEqual([6])
      expect(latest.issued.at(-1)).toMatchObject({ itemCode: 'NAL-07', forItemCode: 'NAL-01' })
      expect(qtyOf('نخاعي للفخذ')?.getAttribute('aria-invalid')).toBe('true')
      expect((reviewButton() as HTMLButtonElement).disabled).toBe(true)
    }
    type(qtyOf('نخاعي للفخذ'), '5')
    expect(latest.requested.map((r) => r.qty)).toEqual([5])
    toReview()
    expect(host.querySelector('[data-testid="issue-review"]')).not.toBeNull()
  })

  it('keeps its label, and posts nothing', async () => {
    onPost.mockResolvedValue({ ok: true, committed: Promise.resolve('acked') })
    await mount(coveredDraft())
    expect(reviewButton()?.textContent).toContain('راجع')
    expect(reviewButton()?.textContent).not.toContain('اعتماد')
    toReview()
    await flush()
    expect(onPost).not.toHaveBeenCalled()
    expect(host.querySelector('[data-testid="issue-review"]')).not.toBeNull()
    expect(currentStep()).toBe('المراجعة')
    expect(host.querySelector('[role="search"]')).toBeNull()
  })

  it('the review goes back to the items as they were', async () => {
    await mount(coveredDraft())
    toReview()
    click(buttonByText(host, 'ارجع للأصناف'))
    expect(host.querySelector('[data-testid="issue-review"]')).toBeNull()
    expect(cards()).toHaveLength(1)
    expect(reviewButton()?.textContent).toContain('راجع')
  })
})

describe('Issue: step 3, the review', () => {
  it('shows requested against issued per item, with the substitute under it', async () => {
    await mount(coveredDraft())
    toReview()
    expect(rows()).toHaveLength(2)
    const cells = [...(rows()[0]?.querySelectorAll('td') ?? [])].map((c) => c.textContent)
    expect(cells[1]).toBe('6')
    expect(cells[2]).toBe('4')
    expect(rowText(1)).toContain('بديل عن 2 نخاعي للفخذ')
    expect(rows()[1]?.querySelectorAll('td')[1]?.textContent).toBe('—')
    expect(host.querySelector('[data-testid="permits"]')?.textContent).toContain('1001')
  })

  it('a covered row has a tick', async () => {
    await mount(addRequested(draftOf(), SCR_01, 3, stock))
    toReview()
    expect(rows()[0]?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('مطابق')
  })

  it('shows the reason on its row', async () => {
    await mount(shortDraft())
    click(buttonByText(card('نخاعي للفخذ')!, 'بديل'))
    click(sheetButton('صرف بالسالب + سبب'))
    click(sheetButton('حالة مستعجلة'))
    click(sheetButton('حفظ السبب'))
    toReview()
    expect(rowText(0)).toContain('الصرف أكتر من الرصيد · السبب: حالة مستعجلة')
  })

  it('shows the counts, the requested and issued values and the difference (FR-045)', async () => {
    await mount(coveredDraft())
    toReview()
    const counts = host.querySelector('[data-testid="counts"]')?.textContent ?? ''
    expect(counts).toContain('1صنف مطلوب')
    expect(counts).toContain('6قطعة خارجة')
    expect(counts).toContain('1بديل')
    const text = host.querySelector('[data-testid="totals"]')?.textContent ?? ''
    // 6 x 2,895.70 = 17,374.20 on both sides: the substitute costs the same.
    expect(text).toContain('17,374.20')
    expect(text).toContain('0.00')
  })

  it('lists what blocks posting and keeps اعتماد off: the representative', async () => {
    await mount(addRequested(draftOf({ rep: '', permits: [] }), SCR_01, 3, stock))
    toReview()
    expect(host.querySelector('[data-testid="problems"]')?.textContent).toContain(
      'اكتب اسم المندوب',
    )
    expect(postButton()?.disabled).toBe(true)
  })

  it('a short item blocks posting and says what to do', async () => {
    await mount(shortDraft())
    toReview()
    expect(rowText(0)).toContain('ناقص 2')
    expect(host.querySelector('[data-testid="problems"]')?.textContent).toContain(
      'ناقص 2. اختار بديل',
    )
    expect(postButton()?.disabled).toBe(true)
  })
})

describe('Issue: a number far from the usual', () => {
  const went = (id: string, qty: number) =>
    mov({ id: `${id}-L1`, type: 'صرف', itemCode: 'SCR-01', qty, source: { kind: 'issue', id } })

  it('is asked about before posting, and again when it changes', async () => {
    const usual = [went('a', 2), went('b', 3)]
    await mount(addRequested(draftOf(), SCR_01, 20, stock), undefined, false, usual)
    toReview()
    const warning = () => host.querySelector('[data-testid="unusual"]')
    expect(warning()?.textContent).toContain('20 قطعة، وأكبر صرف قبل كده 3')
    expect(postButton()?.disabled).toBe(true)
    expect(warning()?.textContent).toContain('SCR-01')
    click(warning()!.querySelector('input'))
    expect(postButton()?.disabled).toBe(false)
    click(buttonByText(host, 'ارجع للأصناف'))
    type(qtyOf(SCR_01.nameAr), '25')
    toReview()
    expect(warning()?.textContent).toContain('25 قطعة')
    expect(postButton()?.disabled).toBe(true)
  })

  it('says nothing of a usual number', async () => {
    const usual = [went('a', 8), went('b', 6)]
    await mount(addRequested(draftOf(), SCR_01, 20, stock), undefined, false, usual)
    toReview()
    expect(host.querySelector('[data-testid="unusual"]')).toBeNull()
    expect(postButton()?.disabled).toBe(false)
  })
})

describe('Issue: step 4, posting', () => {
  const okResult = (): IssuePostResult => ({ ok: true, committed: Promise.resolve('acked') })

  async function confirmOpen() {
    await mount(coveredDraft())
    toReview()
    click(postButton())
  }

  it('اعتماد asks first, restating items, pieces and value', async () => {
    await confirmOpen()
    expect(onPost).not.toHaveBeenCalled()
    expect(dialog()?.textContent).toContain('اعتماد دفعة 14')
    const summary = dialog()?.querySelector('[data-testid="confirm-summary"]')?.textContent ?? ''
    expect(summary).toContain('1 صنف')
    expect(summary).toContain('6 قطعة')
    expect(summary).toContain('17,374.20')
    expect(summary).toContain('إيجي فيكس')
    expect(dialog()?.textContent).toContain('مش هتتعدّل')
  })

  it('says when a batch has no permit, and posts it like any other', async () => {
    await mount({ ...coveredDraft(), permits: [] })
    toReview()
    expect(host.querySelector('[data-testid="issue-review"]')?.textContent).toContain(
      'من غير إذن مريض',
    )
    expect(postButton()?.disabled).toBe(false)
    click(postButton())
    expect(dialog()?.textContent).toContain('من غير إذن مريض')
  })

  it('"لسه، ارجع" posts nothing', async () => {
    await confirmOpen()
    click(sheetButton('لسه، ارجع'))
    await flush()
    expect(onPost).not.toHaveBeenCalled()
    expect(host.querySelector('[data-testid="issue-review"]')).not.toBeNull()
  })

  it('a double tap on the confirm posts once; the sheet keeps its buttons off until it settles', async () => {
    let settle!: (r: IssuePostResult) => void
    onPost.mockReturnValue(new Promise<IssuePostResult>((r) => (settle = r)))
    await confirmOpen()
    const confirm = sheetButton('أيوه، اعتمد الدفعة')
    click(confirm)
    click(confirm)
    await flush()
    expect(onPost).toHaveBeenCalledOnce()
    expect(sheetButton('جاري الاعتماد...')?.disabled).toBe(true)
    expect(sheetButton('لسه، ارجع')?.disabled).toBe(true)
    settle(okResult())
    await flush()
    expect(onPost).toHaveBeenCalledOnce()
    expect(host.textContent).toContain('الدفعة اتعتمدت')
  })

  it('confirming posts the batch, seals it and offers print, a new batch and home', async () => {
    onPost.mockResolvedValue(okResult())
    await confirmOpen()
    click(sheetButton('أيوه، اعتمد الدفعة'))
    await flush()
    expect(onPost).toHaveBeenCalledOnce()
    expect(onPost.mock.calls[0]?.[0]).toEqual(coveredDraft())
    expect(host.querySelector('svg[aria-label*="معتمد"]')?.getAttribute('aria-label')).toContain(
      'دفعة 14',
    )
    expect(host.textContent).toContain('الدفعة اتعتمدت')
    expect(currentStep()).toBe('الاعتماد')
    expect(host.querySelector('[role="search"]')).toBeNull()
    expect(buttonByText(host, 'بديل')).toBeNull()
    expect(buttonByText(host, 'اعتماد')).toBeNull()
    click(buttonByText(host, 'دفعة جديدة'))
    expect(onNewBatch).toHaveBeenCalledOnce()
    click(buttonByText(host, 'الرئيسية'))
    expect(onFinish).toHaveBeenCalledOnce()
  })

  it('shows the problems when the post is refused, and stays on the review', async () => {
    onPost.mockResolvedValue({
      ok: false,
      problems: [{ code: 'no-rep', message: 'اكتب اسم المندوب' }],
    })
    await confirmOpen()
    click(sheetButton('أيوه، اعتمد الدفعة'))
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('اكتب اسم المندوب')
    expect(postButton()?.disabled).toBe(false)
  })

  it('a failure shows a message and keeps the batch', async () => {
    onPost.mockRejectedValue(new Error('idb'))
    await confirmOpen()
    click(sheetButton('أيوه، اعتمد الدفعة'))
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('ما قدرناش نعتمد')
    click(buttonByText(host, 'ارجع للأصناف'))
    expect(cards()).toHaveLength(1)
  })
})

describe('Issue: a posted batch', () => {
  const posted = (): SealedBatch => ({
    seal: { variant: 'posted', day: '2026-10-12' },
    totals: { requestedMinor: 1_000, issuedMinor: 900, differenceMinor: -100 },
  })

  it('shows the seal and the stored totals, and offers no way to edit', async () => {
    await mount(coveredDraft(), posted())
    expect(host.querySelector('svg[aria-label*="معتمد"]')?.getAttribute('aria-label')).toContain(
      'دفعة 14',
    )
    const totals = host.querySelector('[data-testid="totals"]')?.textContent ?? ''
    expect(totals).toContain('10.00')
    expect(totals).toContain('9.00')
    expect(totals).toContain('-1.00')
    expect(host.querySelector('[role="search"]')).toBeNull()
    expect(host.querySelector('ol[aria-label="خطوات الصرف"]')).toBeNull()
    expect(host.querySelectorAll('button')).toHaveLength(0)
    expect(host.textContent).not.toContain('لسه ناقص')
    expect(host.textContent).not.toContain('اتحفظت')
  })

  it('shows the permit numbers of the batch (FR-040)', async () => {
    const withPermits = { ...shortDraft(), permits: ['1001', '1002'] }
    await mount(addSubstitute(withPermits, 'NAL-01', 'NAL-07', 2, stock), posted())
    const permits = host.querySelector('[data-testid="permits"]')?.textContent ?? ''
    expect(permits).toContain('1001')
    expect(permits).toContain('1002')
  })

  it('still shows the substitute under the item it replaced', async () => {
    await mount(coveredDraft(), posted())
    expect(rowText(1)).toContain('بديل عن 2 نخاعي للفخذ')
  })

  it('writes a draft document that matches what the rules accept', () => {
    expect(toDraftDoc(shortDraft()).status).toBe('draft')
  })
})

describe('Issue: a duplicate batch number (R10)', () => {
  it('warns, without renumbering', async () => {
    await mount(shortDraft(), undefined, true)
    expect(host.querySelector('[data-testid="duplicate-number"]')?.textContent).toContain('14')
    expect(latest.number).toBe(14)
  })

  it('stays quiet when the number is its own', async () => {
    await mount(shortDraft())
    expect(host.querySelector('[data-testid="duplicate-number"]')).toBeNull()
  })
})

describe('Issue: on a laptop', () => {
  const GTIN = '6221234567894'
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: true,
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('types the quantity after an item asked for by hand, then the next item', async () => {
    await mount(shortDraft())
    search('10')
    const qty = qtyOf('مسمار قشري')
    expect(document.activeElement).toBe(qty)
    press(qty, 'Enter')
    expect(document.activeElement).toBe(box())
  })

  it('stays in the search after a barcode, so the next one is not typed as a quantity', async () => {
    await mount(shortDraft())
    search(GTIN)
    expect(card('مسمار قشري')).not.toBeNull()
    expect(document.activeElement).toBe(box())
  })

  it('a barcode read into a quantity puts it back and adds its own item', async () => {
    await mount(shortDraft())
    search('7')
    type(qtyOf('نخاعي للساق'), '3')
    press(qtyOf('نخاعي للساق'), 'Enter')
    act(() => qtyOf('نخاعي للساق')?.focus())
    readBarcode(GTIN)
    expect(latest.requested.find((r) => r.itemCode === 'NAL-07')?.qty).toBe(3)
    expect(latest.requested.find((r) => r.itemCode === 'SCR-01')?.qty).toBe(1)
    expect(document.activeElement).toBe(box())
  })

  it('an item asked for again says what was there: the number typed replaces it', async () => {
    await mount(shortDraft())
    search('10')
    type(qtyOf('مسمار قشري'), '3')
    search('10')
    expect(host.querySelector('[data-testid="notice"]')?.textContent).toContain('مطلوب منه 3')
  })

  it('a row that comes back does not take the focus again', async () => {
    await mount(shortDraft())
    search('10')
    click(card('مسمار قشري')!.querySelector('button[aria-label^="مسح"]'))
    expect(document.activeElement).toBe(box())
    search(GTIN)
    expect(document.activeElement).toBe(box())
  })

  it('leaving by the rail keeps a permit that was typed and not added', async () => {
    await mount()
    type(inputByLabel(host, 'رقم إذن المريض (أرقام بس)'), '1002')
    act(() => root.render(null))
    expect(latest.permits).toEqual(['1002'])
  })
})

describe('Issue: ready kits', () => {
  const thigh = {
    id: 'k1',
    name: 'طقم فخذ',
    lines: [
      { itemCode: 'NAL-01', qty: 1 },
      { itemCode: 'SCR-01', qty: 6 },
      { itemCode: 'GONE', qty: 1 },
    ],
  }
  const control = (over: Partial<KitsControl> = {}): KitsControl => ({
    kits: [thigh],
    loaded: true,
    denied: false,
    onSave: vi.fn<KitsControl['onSave']>(),
    onDelete: vi.fn<KitsControl['onDelete']>(),
    ...over,
  })

  async function open(kits: KitsControl, initial = shortDraft()) {
    latest = initial
    await act(async () => {
      root.render(<Harness key={++mounts} initial={initial} kits={kits} />)
    })
    await flush()
    click(buttonByText(host, 'أطقم جاهزة'))
    await flush()
  }
  const asked = () => latest.requested.map((r) => [r.itemCode, r.qty])

  it('adds a kit to the batch in one tap, says what is gone, and takes it back', async () => {
    await open(control())
    click(sheetButton('طقم فخذ'))
    await flush()
    expect(asked()).toEqual([
      ['NAL-01', 7],
      ['SCR-01', 6],
    ])
    expect(host.textContent).toContain('مبقتش موجودة')
    click(buttonByText(host.querySelector('[data-testid="undo"]')!, 'تراجع'))
    expect(asked()).toEqual([['NAL-01', 6]])
  })

  it('keeps saying what was left out, on the review too, until it is dismissed', async () => {
    await open(control())
    click(sheetButton('طقم فخذ'))
    await flush()
    const note = () => host.querySelector('[data-testid="kit-left-out"]')
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(host.querySelector('[data-testid="undo"]')).toBeNull()
    expect(note()?.textContent).toContain('GONE')
    click(reviewButton())
    await flush()
    expect(note()?.textContent).toContain('GONE')
    click(buttonByText(note()!, 'تمام'))
    expect(note()).toBeNull()
  })

  it('stops offering to take the kit back once something else was changed', async () => {
    await open(control())
    click(sheetButton('طقم فخذ'))
    await flush()
    expect(host.querySelector('[data-testid="undo"]')).not.toBeNull()
    type(qtyOf('مسمار قشري'), '9')
    await flush()
    expect(host.querySelector('[data-testid="undo"]')).toBeNull()
  })

  it('does not say there are no kits before the first answer', async () => {
    await open(control({ kits: [], loaded: false }))
    expect(dialog()!.textContent).toContain('بنجيب الأطقم')
    expect(dialog()!.textContent).not.toContain('مفيش أطقم')
  })

  it('keeps the items of the batch as a kit', async () => {
    const onSave = vi.fn<KitsControl['onSave']>()
    await open(control({ onSave }))
    type(inputByLabel(dialog()!, 'كطقم'), 'طقم الكتف')
    submit(dialog()!.querySelector('form'))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'طقم الكتف', lines: [{ itemCode: 'NAL-01', qty: 6 }] }),
    )
  })

  it('deletes a kit only on the second tap', async () => {
    const onDelete = vi.fn<KitsControl['onDelete']>()
    await open(control({ onDelete }))
    const remove = () => dialog()!.querySelector<HTMLButtonElement>('[aria-label$="«طقم فخذ»"]')
    click(remove())
    expect(onDelete).not.toHaveBeenCalled()
    click(remove())
    expect(onDelete).toHaveBeenCalledWith('k1')
  })

  it('says the new version has to be published when the server refuses kits', async () => {
    await open(control({ denied: true }))
    expect(dialog()!.textContent).toContain('نشر النسخة الجديدة')
    expect(dialog()!.querySelector('form')).toBeNull()
  })

  it('has no button when the screen is given no kits', async () => {
    await mount(shortDraft())
    expect(buttonByText(host, 'أطقم جاهزة')).toBeNull()
  })
})

describe('Issue: reading items with the camera', () => {
  const ready = () => draftOf({ rep: 'إيجي فيكس', permits: ['1001'] })
  const notice = () => host.querySelector('[data-testid="notice"]')?.textContent ?? ''
  const lastRead = () => host.querySelector('[data-testid="last-read"]')?.textContent ?? ''
  /** Shows a code after the last one left the view. */
  const show = async (code: ReturnType<typeof ean>): Promise<void> => {
    act(() => void vi.advanceTimersByTime(2_000))
    await act(async () => camera.emit(code))
  }
  const openCamera = async (): Promise<void> => {
    click(buttonByText(host, 'اقرا بالكاميرا'))
    await flush()
  }

  it('adds one piece for each read, by barcode or by the code on the card', async () => {
    await mount(ready())
    await openCamera()
    await show(ean('6221234567894'))
    expect(qtyOf('مسمار قشري')?.value).toBe('1')
    expect(lastRead()).toContain('المطلوب 1')
    // Held in view it is one box, not one a frame.
    await act(async () => camera.emit(ean('6221234567894')))
    expect(qtyOf('مسمار قشري')?.value).toBe('1')
    await show(ean('6221234567894'))
    expect(qtyOf('مسمار قشري')?.value).toBe('2')
    await show({ rawValue: 'NAL-01', format: 'code_128' })
    expect(cards()).toHaveLength(2)
    expect(lastRead()).toContain('نخاعي للفخذ')
    click(buttonByText(host, 'اقفل الكاميرا'))
    expect(host.querySelector('video')).toBeNull()
    expect(lastRead()).toBe('')
  })

  it('says why a read adds nothing', async () => {
    await mount(ready())
    await openCamera()
    await show(ean('4006381333931'))
    expect(notice()).toContain('مش متسجل')
    await show(qr('70000409'))
    expect(notice()).toContain('إذن تسليم')
    await show({ rawValue: 'OLD-01', format: 'code_128' })
    expect(host.querySelector('[data-feedback="blocked"]')?.textContent).toContain('ما اتضافش')
    expect(notice()).not.toBe('')
    expect(cards()).toHaveLength(0)
  })

  it('adds nothing while a quantity is typed or a sheet is open', async () => {
    await mount(shortDraft())
    await openCamera()
    const qty = qtyOf('نخاعي للفخذ')
    act(() => qty?.focus())
    await show(ean('6221234567894'))
    expect(notice()).toContain('خلّص كتابة الكمية')
    act(() => qty?.blur())
    click(buttonByText(host, 'هات بديل'))
    await show(ean('6221234567894'))
    expect(cards()).toHaveLength(1)
  })

  it('adds nothing behind a sheet that lost the focus', async () => {
    await mount(shortDraft())
    await openCamera()
    click(buttonByText(host, 'هات بديل'))
    act(() => (document.activeElement as HTMLElement).blur())
    await show(ean('6221234567894'))
    expect(cards()).toHaveLength(1)
  })

  it('settles a quantity left empty when its item is read again', async () => {
    await mount(shortDraft())
    await openCamera()
    type(qtyOf('نخاعي للفخذ'), '')
    expect(reviewButton()?.disabled).toBe(true)
    await show({ rawValue: 'NAL-01', format: 'code_128' })
    expect(qtyOf('نخاعي للفخذ')?.value).toBe('7')
    expect(reviewButton()?.disabled).toBe(false)
  })

  it('opens only in the bar, not while the details are being filled', async () => {
    await mount()
    expect(buttonByText(host, 'بالكاميرا')).toBeNull()
  })

  it('leaves the search when there is no camera', async () => {
    camera = fakeScanSource({ camera: false })
    await mount(ready())
    await openCamera()
    expect(host.textContent).toContain('الكاميرا مش شغالة')
    expect(buttonByText(host, 'بالكاميرا')).toBeNull()
    expect(box()).not.toBeNull()
  })
})

describe('Issue: a printed card read into a quantity', () => {
  it('asks for its own item and leaves the count as it was', async () => {
    await mount(shortDraft())
    act(() => qtyOf('نخاعي للفخذ')?.focus())
    readBarcode('SCR-01')
    expect(qtyOf('نخاعي للفخذ')?.value).toBe('6')
    expect(qtyOf('مسمار قشري')?.value).toBe('1')
  })
})
