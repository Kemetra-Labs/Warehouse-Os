import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../src/data/convert'
import ImportParity from '../../../src/ui/screens/ImportParity'
import { buttonByText, click, flush } from '../../helpers/dom'
import { item } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  balance: 0,
  runImport: vi.fn(),
  updateItems: vi.fn(),
  here: [] as unknown[],
  imported: null as unknown,
}))

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({
    items: mocks.here,
    stored: { items: mocks.here },
    movements: [],
    settings: { ...DEFAULT_SETTINGS, workbookImport: mocks.imported },
  }),
}))
vi.mock('../../../src/data/repos/importStore', () => ({ createImportStore: () => ({}) }))
vi.mock('../../../src/data/repos/items', () => ({ updateItems: mocks.updateItems }))
vi.mock('../../../src/data/importWriter', () => ({
  AlreadyImportedError: class extends Error {},
  runImport: mocks.runImport,
}))
vi.mock('../../../src/ui/screens/AuthorityImport', () => ({ AuthorityImport: () => null }))
vi.mock('../../../src/excel/importWorkbook', () => ({
  importWorkbook: () => ({
    items: [item('SCR-01')],
    blanks: {},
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
  mocks.updateItems.mockReset().mockResolvedValue(undefined)
  mocks.here = []
  mocks.imported = null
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

describe('an item the program already has', () => {
  const here = () => item('SCR-01', { nameAr: 'اسم كتبته بإيدي', supplier: 'شركتي' })
  const box = () => host.querySelector('[data-testid="workbook-diffs"]')
  const radio = (legend: string, n: 0 | 1) =>
    [...host.querySelectorAll('fieldset')]
      .find((f) => f.querySelector('legend')?.textContent === legend)!
      .querySelectorAll<HTMLInputElement>('input[type="radio"]')[n]!

  it("shows both values, keeps the program's, and writes only what was picked", async () => {
    const mine = here()
    mocks.here = [mine]
    await open(0)
    expect(box()?.textContent).toContain('اسم كتبته بإيدي')
    expect(box()?.textContent).toContain('صنف SCR-01')
    expect(radio('الاسم بالعربي', 0).checked).toBe(true)
    click(radio('الاسم بالعربي', 1))
    click(importButton())
    await flush()
    expect(mocks.runImport).toHaveBeenCalledTimes(1)
    expect(mocks.updateItems).toHaveBeenCalledWith([
      { base: mine, patch: { nameAr: 'صنف SCR-01' }, over: null },
    ])
  })

  it('changes nothing when nothing was picked', async () => {
    mocks.here = [here()]
    await open(0)
    click(importButton())
    await flush()
    expect(mocks.updateItems).toHaveBeenCalledWith([])
  })

  it('says nothing about an item that is the same', async () => {
    mocks.here = [item('SCR-01')]
    await open(0)
    expect(box()).toBeNull()
  })

  it('keeps the choices when the import stops halfway', async () => {
    mocks.here = [here()]
    mocks.runImport.mockRejectedValue(new Error('offline'))
    await open(0)
    click(radio('الاسم بالعربي', 1))
    click(importButton())
    await flush()
    expect(mocks.updateItems).not.toHaveBeenCalled()
    expect(radio('الاسم بالعربي', 1).checked).toBe(true)
  })

  it('offers the same after the import, with a button of its own', async () => {
    const mine = here()
    mocks.here = [mine]
    mocks.imported = { importedAt: { toMillis: () => 1 }, movementCount: 0, fileName: 'a.xlsx' }
    await open(0)
    expect(buttonByText(host, 'ما اخترتش حاجة من الملف')?.disabled).toBe(true)
    click(buttonByText(host, 'خد كله من الملف')!)
    click(buttonByText(host, 'سجّل اختياري (2)')!)
    await flush()
    expect(mocks.updateItems).toHaveBeenCalledWith([
      { base: mine, patch: { nameAr: 'صنف SCR-01', supplier: 'مورد' }, over: null },
    ])
    expect(host.querySelector('[data-testid="picks-saved"]')?.textContent).toContain('صنف واحد')
  })

  it('says so when the server refuses the choices, and keeps them', async () => {
    mocks.here = [here()]
    mocks.imported = { importedAt: { toMillis: () => 1 }, movementCount: 0, fileName: 'a.xlsx' }
    mocks.updateItems.mockRejectedValue(new Error('refused'))
    await open(0)
    click(radio('الشركة الموردة', 1))
    click(buttonByText(host, 'سجّل اختياري (1)')!)
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('ما اتسجلتش')
    expect(radio('الشركة الموردة', 1).checked).toBe(true)
  })
})
