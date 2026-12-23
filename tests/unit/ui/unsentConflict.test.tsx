import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OutboxEntry } from '../../../src/data/outbox'
import { CONFLICT_MESSAGE } from '../../../src/data/post'
import { syncStore } from '../../../src/data/sync'
import Unsent from '../../../src/ui/screens/Unsent'
import { buttonByText, click, flush } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ rows: [] as unknown[], markReviewed: vi.fn() }))
vi.mock('../../../src/data/DataProvider', () => {
  const outbox = {
    list: () => Promise.resolve(mocks.rows),
    subscribe: () => () => undefined,
    markReviewed: mocks.markReviewed,
  }
  return { useData: () => ({ outbox, items: [], invalidDocs: [] }) }
})

const row = (over: Partial<OutboxEntry>): OutboxEntry => ({
  id: 'r1',
  kind: 'entry',
  payload: {},
  status: 'failed',
  error: 'permission-denied',
  createdAt: 1,
  ...over,
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  mocks.markReviewed.mockReset().mockResolvedValue(undefined)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
async function mount(rows: OutboxEntry[]) {
  mocks.rows = rows
  await act(async () => root.render(<Unsent />))
  await flush()
}

it('a conflict explains itself and is closed by reviewing it, not by a retry', async () => {
  await mount([row({ error: `denied: ${CONFLICT_MESSAGE}` })])
  expect(host.textContent).toContain('اتعتمد من جهاز تاني بأرقام مختلفة')
  expect(buttonByText(host, 'إعادة المحاولة')).toBeFalsy()
  click(buttonByText(host, 'تمام، راجعت'))
  expect(mocks.markReviewed).toHaveBeenCalledWith('r1')
})

it('an ordinary refusal keeps its retry', async () => {
  await mount([row({})])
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
