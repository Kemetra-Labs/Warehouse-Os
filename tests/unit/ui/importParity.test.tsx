import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../src/data/convert'
import ImportParity from '../../../src/ui/screens/ImportParity'
import { buttonByText, click, flush } from '../../helpers/dom'
import { item } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ balance: 0, runImport: vi.fn() }))

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({ items: [], movements: [], settings: DEFAULT_SETTINGS }),
}))
vi.mock('../../../src/data/repos/importStore', () => ({ createImportStore: () => ({}) }))
vi.mock('../../../src/data/importWriter', () => ({
  AlreadyImportedError: class extends Error {},
  runImport: mocks.runImport,
}))
vi.mock('../../../src/ui/screens/AuthorityImport', () => ({ AuthorityImport: () => null }))
vi.mock('../../../src/excel/importWorkbook', () => ({
  importWorkbook: () => ({
    items: [item('SCR-01')],
    movements: [],
    cached: [{ code: 'SCR-01', balance: mocks.balance, status: '' }],
    remappedRows: [],
    openingBalances: {},
    warnings: [],
    gtinCount: 0,
  }),
}))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.runImport.mockReset().mockResolvedValue(undefined)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function choose(): Promise<void> {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = { name: 'store.xlsx', arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  act(() => void input.dispatchEvent(new Event('change', { bubbles: true })))
  await flush()
}

async function open(balance: number): Promise<void> {
  mocks.balance = balance
  act(() =>
    root.render(
      <MemoryRouter>
        <ImportParity />
      </MemoryRouter>,
    ),
  )
  await choose()
}

const importButton = () => buttonByText(host, 'استورد') as HTMLButtonElement
const checkbox = () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')

describe('importing the workbook', () => {
  it('starts at once when every balance matches, then offers a backup', async () => {
    await open(0)
    expect(checkbox()).toBeNull()
    click(importButton())
    await flush()
    expect(mocks.runImport).toHaveBeenCalledTimes(1)
    expect(host.querySelector('a[href="/exports"]')).not.toBeNull()
  })

  it('waits for the differences to be accepted, for every file anew', async () => {
    await open(5)
    expect(importButton().disabled).toBe(true)
    click(checkbox()!)
    expect(importButton().disabled).toBe(false)
    await choose()
    expect(importButton().disabled).toBe(true)
    click(checkbox()!)
    click(importButton())
    await flush()
    expect(mocks.runImport).toHaveBeenCalledTimes(1)
  })

  it('says that the network is gone when the import stands still', async () => {
    await open(0)
    mocks.runImport.mockReturnValue(new Promise(() => undefined))
    vi.useFakeTimers()
    try {
      await act(async () => importButton().click())
      expect(host.querySelector('[data-testid="stalled"]')).toBeNull()
      act(() => void vi.advanceTimersByTime(20_000))
      expect(host.querySelector('[data-testid="stalled"]')?.textContent).toContain('النت مقطوع')
    } finally {
      vi.useRealTimers()
    }
  })
})
