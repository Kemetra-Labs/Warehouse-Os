import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { issueEntry, manualEntry, project, type StoredEntry } from '../../../src/domain/entry'
import { toPostBatch } from '../../../src/domain/issue'
import { addRequested } from '../../../src/domain/issueEdit'
import { planReturn, returnableLines } from '../../../src/domain/returns'
import { entrySchema, type NewEntry } from '../../../src/domain/types'
import { IssueReturn } from '../../../src/ui/screens/IssueReturn'
import ItemStatement from '../../../src/ui/screens/reports/ItemStatement'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { draftOf, priced, stockOf, TODAY } from '../../helpers/issueFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, back: vi.fn() }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))
vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/repos/movements', () => ({ returnFromBatch: mocks.back }))

const CTX = { uid: 'owner', deviceId: 'dev' }
const A = priced('A-1', 1000)
const draft = addRequested(draftOf(), A, 3, stockOf([{ code: 'A-1', qty: 9 }]))
const stored = (id: string, entry: NewEntry): StoredEntry => ({
  ...entrySchema.parse({ ...entry, postedAt: { toMillis: () => 1 } }),
  id,
})
const issue = stored(
  'b',
  issueEntry(draft, toPostBatch(draft, { id: 'b', items: [A], ...CTX }), CTX),
)
const view = (entries: StoredEntry[]) => project({ items: [A], entries, drafts: [] })
const lines = returnableLines(view([issue]).movements, 'b')
const plan = planReturn(lines, new Map([['b-L1', 1]]), { batchId: 'b', today: TODAY, ...CTX })
const returned = plan.ok ? plan.returns.map((r) => stored(r.id, manualEntry(r.id, r.movement))) : []

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  mocks.back.mockReset().mockResolvedValue({ ok: true, committed: Promise.resolve('acked') })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
async function mount(entries: StoredEntry[], el: ReactElement): Promise<void> {
  mocks.data = { ...view(entries), outbox: {} }
  await act(async () => root.render(el))
  await flush()
}
const batchOf = (entries: StoredEntry[]) => view(entries).issueBatches[0]!
const qty = () => document.querySelector('[role="dialog"] input')
const save = () => buttonByText(document.body, 'سجّل المرتجع')

describe('returning from a posted batch', () => {
  it('records what came back, never more than went out', async () => {
    await mount([issue], <IssueReturn batch={batchOf([issue])} />)
    click(buttonByText(host, 'رجّع أصناف من الدفعة'))
    expect(save()?.disabled).toBe(true)
    type(qty(), '4')
    expect(document.body.textContent).toContain('أقصى حاجة ترجع 3')
    expect(save()?.disabled).toBe(true)
    type(qty(), '2')
    click(save())
    await flush()
    const input = mocks.back.mock.calls[0]?.[0] as { quantities: Map<string, number> }
    expect([...input.quantities]).toEqual([['b-L1', 2]])
  })

  it('says why it was refused, or that it failed, and stays open', async () => {
    await mount([issue], <IssueReturn batch={batchOf([issue])} />)
    click(buttonByText(host, 'رجّع أصناف من الدفعة'))
    type(qty(), '1')
    mocks.back.mockResolvedValueOnce({ ok: false, problems: [{ code: 'qty', message: 'مرفوض' }] })
    click(save())
    await flush()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('مرفوض')
    mocks.back.mockRejectedValueOnce(new Error('x'))
    click(save())
    await flush()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('دوس تاني')
  })

  it('after a save that broke midway, sends only the very same again', async () => {
    await mount([issue], <IssueReturn batch={batchOf([issue])} />)
    click(buttonByText(host, 'رجّع أصناف من الدفعة'))
    type(qty(), '1')
    mocks.back.mockRejectedValueOnce(new Error('storage full'))
    click(save())
    await flush()
    // Its first line is in the book by now: that must not turn the retry into a second return.
    await mount([issue, ...returned], <IssueReturn batch={batchOf([issue, ...returned])} />)
    expect(qty()).toBeNull()
    click(save())
    await flush()
    expect(mocks.back.mock.calls[1]).toEqual(mocks.back.mock.calls[0])
  })

  it('says when more came back than went out', async () => {
    const twice = planReturn(lines, new Map([['b-L1', 3]]), { batchId: 'b', today: TODAY, ...CTX })
    if (!twice.ok) throw new Error('refused')
    const more = twice.returns.map((r) => stored(r.id, manualEntry(r.id, r.movement)))
    const all = [issue, ...returned, ...more]
    await mount(
      all,
      <MemoryRouter>
        <IssueReturn batch={batchOf(all)} />
      </MemoryRouter>,
    )
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('زيادة 1')
  })

  it('shows what came back, and warns when a cancel did not take it along', async () => {
    const all = [issue, ...returned]
    await mount(all, <IssueReturn batch={batchOf(all)} />)
    expect(host.querySelector('[data-testid="batch-returns"]')?.textContent).toContain('1')
    await mount(all, <IssueReturn batch={{ ...batchOf(all), status: 'cancelled' }} />)
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    expect(buttonByText(host, 'رجّع أصناف')).toBeNull()
  })
})

describe('the item statement', () => {
  const at = (path: string) => (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/reports/item/:code" element={<ItemStatement />} />
      </Routes>
    </MemoryRouter>
  )

  it('lists every movement with its document, its party and the balance after it', async () => {
    await mount([issue, ...returned], at('/reports/item/A-1'))
    const rows = [...host.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((td) => td.textContent),
    )
    expect(rows.map((r) => r.slice(4))).toEqual([
      ['إيجي فيكس', '', '3', '-3'],
      ['إيجي فيكس', '1', '', '-2'],
    ])
    expect(host.querySelector('tbody a')?.getAttribute('href')).toBe('/issue/b')
  })

  it('takes its days from the address, and says when there is nothing', async () => {
    await mount([issue], at('/reports/item/A-1?from=2026-10-13&to=2026-10-14'))
    expect(host.textContent).toContain('مفيش حركة على الصنف ده')
    expect(host.textContent).toContain('من 13/10/2026 لحد 14/10/2026')
    const from = host.querySelector('input')
    type(from, '2026-10-12')
    expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
    await mount([issue], <div key="x">{at('/reports/item/NONE')}</div>)
    expect(host.textContent).toContain('مفيش صنف بالكود')
  })
})
