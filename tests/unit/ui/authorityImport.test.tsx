import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthorityImport } from '../../../src/ui/screens/AuthorityImport'
import { buttonByText, click, flush } from '../../helpers/dom'
import { item } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ITEMS = [item('SCR-01', { authorityCode: '70000001' }), item('SCR-02')]
const mocks = vi.hoisted(() => ({ setAuthorityCodes: vi.fn(), updateItems: vi.fn() }))

vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({ items: ITEMS, stored: { items: ITEMS } }),
}))
vi.mock('../../../src/data/repos/items', () => mocks)
vi.mock('../../../src/excel/importAuthorityCodes', async (original) => ({
  ...(await original<object>()),
  readAuthorityMapping: () => ({
    updates: [{ itemCode: 'SCR-02', authorityCode: '70000002' }],
    changes: [{ itemCode: 'SCR-01', authorityCode: '70000009', current: '70000001' }],
    unchanged: 0,
    skippedUnconfirmed: 0,
    unknownCodes: [],
    rejected: [],
  }),
}))

let host: HTMLDivElement
let root: Root

beforeEach(async () => {
  mocks.setAuthorityCodes.mockReset().mockResolvedValue(undefined)
  mocks.updateItems.mockReset().mockResolvedValue(undefined)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<AuthorityImport />))
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = { name: 'codes.xlsx', arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  act(() => void input.dispatchEvent(new Event('change', { bubbles: true })))
  await flush()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('an item that already has another authority code', () => {
  it("keeps its code when the file's was not picked", async () => {
    expect(host.querySelector('[data-testid="authority-changes"]')?.textContent).toContain(
      '70000001',
    )
    click(buttonByText(host, 'حدّث 1 صنف')!)
    await flush()
    expect(mocks.setAuthorityCodes).toHaveBeenCalledWith([
      { itemCode: 'SCR-02', authorityCode: '70000002' },
    ])
    expect(mocks.updateItems).toHaveBeenCalledWith([])
  })

  it('takes the picked code, over the one that was shown', async () => {
    click(host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]!)
    click(buttonByText(host, 'حدّث 2 صنف')!)
    await flush()
    expect(mocks.updateItems).toHaveBeenCalledWith([
      { base: ITEMS[0], patch: { authorityCode: '70000009' } },
    ])
  })
})
