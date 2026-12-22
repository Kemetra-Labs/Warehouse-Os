import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHeldCounts } from '../../../src/data/heldCounts'
import { bookMark, newCountDraft, setCount, type CountDraft } from '../../../src/domain/count'
import type { CountRow } from '../../../src/domain/entry'
import CountFlow from '../../../src/ui/screens/count/CountFlow'
import CountStart from '../../../src/ui/screens/count/CountStart'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { ITEM_A, ITEM_B } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const at = (ms: number) => ({ toMillis: () => ms })
const move = (id: string, itemCode: string, qty: number, ms: number, kind: string) => ({
  id,
  itemCode,
  qty,
  type: kind === 'receipt' ? 'إضافة' : 'تسوية',
  postedAt: at(ms),
  reverses: null,
  source: { kind, id: null },
})

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  post: vi.fn(),
  save: vi.fn(),
  saveHeld: vi.fn(),
}))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/useLedger', () => ({
  useLedger: () => {
    const rows = [ITEM_A, ITEM_B].map((item) => ({ item, balance: 10 }))
    return { rows, byCode: new Map(rows.map((r) => [r.item.code, r])) }
  },
}))
vi.mock('../../../src/data/repos/counts', () => ({
  postCount: mocks.post,
  saveCountDraft: mocks.save,
  saveHeldCount: mocks.saveHeld,
  cancelCount: vi.fn(),
}))
vi.mock('../../../src/data/repos/entries', () => ({ deleteDraftDoc: () => Promise.resolve() }))

const stock = [move('a', ITEM_A.code, 10, 1, 'receipt'), move('b', ITEM_B.code, 10, 1, 'receipt')]

const NOW = 1_766_000_000_000
const start = newCountDraft('', '2025-12-17')
const count = (d: CountDraft, code: string, qty: number) =>
  setCount(d, code, qty, {
    bookQty: 10,
    ...bookMark(stock.filter((m) => m.itemCode === code)),
    priceMinor: 100,
    nowMs: NOW,
  })
const row = (draft: CountDraft, over: Partial<CountRow> = {}): CountRow => ({
  ...draft,
  lines: [...draft.lines],
  id: 'k',
  status: 'draft',
  postedAt: null,
  cancelledAt: null,
  cancelReason: null,
  ...over,
})
let host: HTMLDivElement
let root: Root
let router: ReturnType<typeof createMemoryRouter>

const load = (over: Record<string, unknown>): void => {
  mocks.data = {
    counts: [],
    items: [ITEM_A, ITEM_B],
    movements: stock,
    receipts: [],
    issueBatches: [],
    issueBatchesLoaded: true,
    outbox: {},
    ...over,
  }
}
const render = async (): Promise<void> => {
  await act(async () => root.render(<RouterProvider router={router} key={Math.random()} />))
  await flush()
}
async function open(path: string, over: Record<string, unknown> = {}): Promise<void> {
  load(over)
  router = createMemoryRouter(
    [
      { path: '/count', element: <CountStart /> },
      { path: '/count/:id', element: <CountFlow /> },
    ],
    { initialEntries: [path] },
  )
  await render()
}
const qty = (name: string) => host.querySelector(`input[aria-label="العدد الفعلي: ${name}"]`)
const text = (): string => host.textContent ?? ''
const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`)

beforeEach(() => {
  localStorage.clear()
  for (const id of Object.keys(getHeldCounts().getState())) getHeldCounts().discard(id)
  vi.stubGlobal('scrollTo', () => undefined)
  mocks.save.mockReset().mockResolvedValue(undefined)
  mocks.post.mockReset().mockResolvedValue({ ok: true, committed: Promise.resolve('acked') })
  mocks.saveHeld.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('typing a count', () => {
  it('a number with a comma never leaves its first digit counted', async () => {
    await open('/count/k?scope=')
    const field = qty(ITEM_A.nameAr)
    type(field, '1')
    expect(byTestId('count-progress')?.textContent).toContain('اتعدّ 1 من 2')
    type(field, '1,')
    expect(byTestId('count-progress')?.textContent).toContain('اتعدّ 0 من 2')
    type(field, '1,200')
    click(buttonByText(host, 'راجع الفروق'))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('عدد مش صحيح')
    expect(document.activeElement).toBe(qty(ITEM_A.nameAr))
    type(field, '1200')
    expect(byTestId('count-progress')?.textContent).toContain('اتعدّ 1 من 2')
  })
})

describe('reviewing a count', () => {
  const both = count(count(start, ITEM_A.code, 8), ITEM_B.code, 8)

  it('asks about a settlement by hand before it lets the count be posted', async () => {
    await open('/count/k?step=review', {
      counts: [row(both)],
      receipts: [{ status: 'draft' }],
      movements: [
        ...stock,
        move('other-count', ITEM_A.code, -2, NOW + 1000, 'count'),
        move('by-hand', ITEM_B.code, -2, NOW + 1000, 'manual'),
      ],
    })
    expect(byTestId('open-docs')?.textContent).toContain('1 مستند')
    expect(byTestId('corrected')?.textContent).toContain('1 صنف')
    const approve = () => buttonByText(host, 'اعتماد')
    expect(approve()?.disabled).toBe(true)
    click(buttonByText(host, 'تصليح لغلط في الدفتر'))
    expect(byTestId('questions')).toBeNull()
    expect(approve()?.disabled).toBe(false)
    click(approve())
    click(buttonByText(host, 'أيوه، اعتمد الجرد'))
    await flush()
    const { draft } = mocks.post.mock.calls[0]?.[0] as { draft: CountDraft }
    expect(draft.lines.map((l) => [l.countedQty, l.bookQty])).toEqual([
      [8, 8],
      [8, 8],
    ])
  })

  it('has an item counted again when the ledger cannot tell', async () => {
    const odd = { ...both, lines: both.lines.map((l) => ({ ...l, bookMoves: 5 })) }
    await open('/count/k?step=review', { counts: [row(odd)] })
    expect(byTestId('questions')?.textContent).toContain('2 صنف')
    click(buttonByText(host, 'هعدّه تاني'))
    expect(byTestId('questions')?.textContent).toContain('1 صنف')
    expect(byTestId('uncounted')?.textContent).toContain('1 صنف')
  })
})

describe('what the server did not take', () => {
  const typed = async (): Promise<void> => {
    await open('/count/k?scope=')
    type(qty(ITEM_A.nameAr), '8')
    await flush()
  }

  it('is offered when the count was posted on the other device', async () => {
    await typed()
    const posted = row(count(start, ITEM_B.code, 10), { status: 'posted', postedAt: at(NOW) })
    await open('/count/k', { counts: [posted] })
    expect(byTestId('held-count')?.textContent).toContain('1 صنف')
    click(buttonByText(host, 'ابدأ جرد جديد بيهم'))
    const [id, draft] = mocks.saveHeld.mock.calls[0] as [string, CountDraft]
    expect(id).not.toBe('k')
    expect(draft.lines).toMatchObject([{ itemCode: ITEM_A.code, countedQty: 8 }])
    expect(router.state.location.pathname).toBe(`/count/${id}`)
  })

  it('is offered on the count screens when the draft is gone, and can be let go', async () => {
    await typed()
    await open('/count/k')
    expect(text()).toContain('مش مفتوح')
    expect(byTestId('held-count')).not.toBeNull()
    await open('/count')
    click(buttonByText(host, 'مش محتاجهم'))
    expect(byTestId('held-count')).toBeNull()
  })

  it('is not offered when the other device cleared it later', async () => {
    await typed()
    const line = getHeldCounts().getState()['k']!.lines[0]!
    const cleared = { ...line, countedQty: null, countedAtMs: line.countedAtMs + 1 }
    await open('/count/k', { counts: [row({ ...start, lines: [cleared] })] })
    await open('/count/k')
    expect(byTestId('held-count')).toBeNull()
  })

  it('a count that is gone is not opened again by its address', async () => {
    await typed()
    mocks.save.mockClear()
    await open('/count/k?scope=')
    expect(byTestId('held-count')).not.toBeNull()
    expect(qty(ITEM_A.nameAr)).toBeNull()
  })

  it.each([
    ['conflict', true],
    ['acked', false],
  ])('stays held when the post is refused (%s)', async (outcome, kept) => {
    mocks.post.mockResolvedValue({ ok: true, committed: Promise.resolve(outcome) })
    getHeldCounts().hold('k', count(start, ITEM_A.code, 8))
    await open('/count/k?step=review', { counts: [row(start)] })
    // The line that had not been saved is back in its count.
    expect(byTestId('count-summary')?.textContent).toContain('اتعدّ1')
    click(buttonByText(host, 'اعتماد'))
    click(buttonByText(host, 'أيوه، اعتمد الجرد'))
    await flush()
    expect('k' in getHeldCounts().getState()).toBe(kept)
  })

  it('is not offered while the count is open, or when the posted count has it', async () => {
    await typed()
    const draft = getHeldCounts().getState()['k']!
    await open('/count', { counts: [row(draft)] })
    expect(byTestId('held-count')).toBeNull()
    expect(byTestId('overlap')).not.toBeNull()
    await open('/count/k', { counts: [row(draft, { status: 'posted', postedAt: at(NOW) })] })
    expect(byTestId('held-count')).toBeNull()
  })
})

describe('the record', () => {
  const posted = (id: string) =>
    row(count(start, ITEM_A.code, 8), { id, status: 'posted', postedAt: at(NOW + 5000) })

  it('says that only differences are printed, and warns of a difference settled twice', async () => {
    await open('/count/k', { counts: [posted('k'), posted('k2')] })
    expect(text()).toContain('اتحسب فرقهم مرتين')
    expect(text()).toContain('أي صنف مش مكتوب هنا ما اتعدّش')
    click(host.querySelector('input[type="checkbox"]'))
    expect(text()).toContain('المحضر ده فيه الفروق بس')
    expect(text()).toContain('فيهم فرق · الفروق بس')
  })
})
