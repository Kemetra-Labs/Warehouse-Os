import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OutboxEntry } from '../../../src/data/outbox'
import { CONFLICT_MESSAGE } from '../../../src/data/post'
import { syncStore } from '../../../src/data/sync'
import Unsent from '../../../src/ui/screens/Unsent'
import { buttonByText, click, flush } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
  drafts: [] as unknown[],
  markReviewed: vi.fn(),
  dropRefused: vi.fn(),
  restore: vi.fn(),
  draftFromRefused: vi.fn(),
  deleteRefusedDraft: vi.fn(),
  retryOutboxEntry: vi.fn(),
}))
vi.mock('../../../src/data/repos/unsent', () => mocks)
vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/DataProvider', () => {
  const outbox = {
    list: () => Promise.resolve(mocks.rows),
    subscribe: () => () => undefined,
    markReviewed: mocks.markReviewed,
    restore: mocks.restore,
  }
  return {
    useData: () => ({
      outbox,
      items: [],
      movements: [],
      invalidDocs: [],
      issueBatchesLoaded: true,
      stored: { entries: [], drafts: mocks.drafts },
    }),
  }
})

const row = (over: Partial<OutboxEntry>): OutboxEntry => ({
  id: 'r1',
  kind: 'entry',
  payload: {},
  status: 'failed',
  error: 'permission-denied: no',
  createdAt: 1,
  ...over,
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.resetAllMocks()
  for (const m of [mocks.markReviewed, mocks.restore]) {
    m.mockResolvedValue(undefined)
  }
  mocks.retryOutboxEntry.mockResolvedValue({ ok: true, outcome: Promise.resolve('acked') })
  mocks.dropRefused.mockResolvedValue('dropped')
  mocks.drafts = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const Where = () => <output>{useLocation().pathname}</output>
const where = () => host.querySelector('output')?.textContent

async function mount(rows: OutboxEntry[]) {
  mocks.rows = rows
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Unsent />
        <Where />
      </MemoryRouter>,
    ),
  )
  await flush()
}

it('a conflict explains itself and is closed by reviewing it, not by a retry', async () => {
  await mount([row({ error: `denied: ${CONFLICT_MESSAGE}` })])
  expect(host.textContent).toContain('اتعتمد من جهاز تاني بأرقام مختلفة')
  expect(buttonByText(host, 'إعادة المحاولة')).toBeFalsy()
  click(buttonByText(host, 'تمام، راجعت'))
  expect(mocks.markReviewed).toHaveBeenCalledWith('r1')
})

const receipt = {
  supplier: 'الأمل',
  deliveryNo: '55',
  invoiceNo: '',
  invoiceDate: null,
  supplyRequestNo: null,
  supplyOrderNo: null,
  businessDate: '2026-10-12',
  lines: [],
}
const entry = {
  kind: 'receipt',
  businessDate: '2026-10-12',
  createdBy: 'owner',
  deviceId: 'dev',
  movements: [],
  receipt,
  issue: null,
  target: null,
  reason: null,
}
const refused = row({ payload: { id: 'r1', entry, label: 'استلام إذن 55', gtinLinks: [] } })
const draft = (over: object) => ({
  ...receipt,
  id: 'r1',
  kind: 'receipt',
  status: 'draft',
  ...over,
})

it('an ordinary refusal keeps its retry', async () => {
  await mount([refused])
  click(buttonByText(host, 'إعادة المحاولة'))
  expect(mocks.retryOutboxEntry).toHaveBeenCalledWith(refused, expect.anything())
  expect(host.textContent).toContain('قواعد السيرفر أقدم')
  expect(buttonByText(host, 'إعادة المحاولة')).toBeTruthy()
  expect(buttonByText(host, 'تمام، راجعت')).toBeFalsy()
})

it('a reviewed document stays listed and exportable, and no longer counts as unsent', async () => {
  await mount([row({ status: 'reviewed', error: CONFLICT_MESSAGE })])
  expect(host.querySelector('[data-status="reviewed"]')).not.toBeNull()
  expect(buttonByText(host, 'تصدير لإكسيل')).toBeTruthy()
  expect(host.textContent).toContain('مفيش حاجة متعلّقة')
  expect(host.textContent).not.toContain('كل المستندات اتبعتت')
})

it('with nothing listed, it says everything was sent', async () => {
  await mount([])
  expect(host.textContent).toContain('كل المستندات اتبعتت')
})

it('says edits still wait, and not that all was sent', async () => {
  syncStore.reportPending('test', 1)
  await mount([])
  expect(host.textContent).toContain('فيه تعديلات')
  expect(host.textContent).not.toContain('كل المستندات اتبعتت')
  // A refusal wins the pill, and hides nothing here.
  act(() => syncStore.reportRejected())
  expect(host.textContent).toContain('السيرفر رفض تعديل')
  expect(host.textContent).toContain('فيه تعديلات')
  expect(host.textContent).not.toContain('كل المستندات اتبعتت')
  act(() => syncStore.clearRejected())
  act(() => syncStore.reportPending('test', 0))
})

it('fixing writes the refused document back as its draft and opens it', async () => {
  await mount([refused])
  click(buttonByText(host, 'صلّحه'))
  expect(mocks.draftFromRefused).toHaveBeenCalledWith(refused)
  expect(where()).toBe('/receive/r1')
})

it('a draft that is still there is opened, not written over', async () => {
  mocks.drafts = [draft({})]
  await mount([refused])
  click(buttonByText(host, 'صلّحه'))
  expect(mocks.draftFromRefused).not.toHaveBeenCalled()
  expect(where()).toBe('/receive/r1')
})

it('asks which one to go on from when the draft differs, and offers no blind retry', async () => {
  mocks.drafts = [draft({ deliveryNo: '56' })]
  await mount([refused])
  expect(buttonByText(host, 'إعادة المحاولة')).toBeFalsy()
  click(buttonByText(host, 'صلّحه'))
  expect(where()).toBe('/')
  click(buttonByText(host, 'المستند اللي اترفض (ياخد مكان المسودة)'))
  expect(mocks.draftFromRefused).toHaveBeenCalledWith(refused)
  expect(where()).toBe('/receive/r1')
})

it('cancelling asks first, then closes the document and deletes its draft', async () => {
  mocks.drafts = [draft({})]
  await mount([refused])
  click(buttonByText(host, 'الغيه'))
  expect(mocks.dropRefused).not.toHaveBeenCalled()
  click(buttonByText(host, 'أيوه، الغيه'))
  await flush()
  expect(mocks.dropRefused).toHaveBeenCalledWith([refused], false, expect.anything())
  expect(mocks.deleteRefusedDraft).toHaveBeenCalledWith('r1')
})

it('cancelling keeps a draft that was edited since', async () => {
  mocks.drafts = [draft({ deliveryNo: '56' })]
  await mount([refused])
  click(buttonByText(host, 'الغيه'))
  expect(host.textContent).toContain('هتفضل زي ما هي')
  click(buttonByText(host, 'أيوه، الغيه'))
  await flush()
  expect(mocks.dropRefused).toHaveBeenCalledWith([refused], false, expect.anything())
  expect(mocks.deleteRefusedDraft).not.toHaveBeenCalled()
})

it('a cancelled document is out of the count and can be brought back', async () => {
  await mount([{ ...refused, status: 'dropped' }])
  expect(host.textContent).toContain('مفيش حاجة متعلّقة')
  click(buttonByText(host, 'رجّعه'))
  expect(mocks.restore).toHaveBeenCalledWith('r1')
})

it('keeps the draft and says so when the server could not be asked', async () => {
  mocks.drafts = [draft({})]
  mocks.dropRefused.mockResolvedValue('unknown')
  await mount([{ ...refused, error: 'permission-denied: no: unavailable: offline' }])
  click(buttonByText(host, 'الغيه'))
  click(buttonByText(host, 'أيوه، الغيه'))
  await flush()
  expect(mocks.dropRefused).toHaveBeenCalledWith(expect.anything(), true, expect.anything())
  expect(mocks.deleteRefusedDraft).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('مينفعش يتلغي')
})
