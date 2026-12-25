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
  confirmed: true,
  save: vi.fn(),
  current: vi.fn(),
  entries: [] as unknown[],
  invalid: [] as unknown[],
  weeks: {} as Record<string, unknown>,
}))

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner' } } }),
}))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({
    items: mocks.here,
    stored: { items: mocks.here, entries: mocks.entries },
    movements: [],
    stale: false,
    invalidDocs: mocks.invalid,
    serverConfirmed: mocks.confirmed,
    settings: { ...DEFAULT_SETTINGS, workbookImport: mocks.imported },
  }),
}))
vi.mock('../../../src/data/ParityWeeksProvider', () => ({ useParityWeeks: () => mocks.weeks }))
vi.mock('../../../src/data/repos/parityWeeks', () => ({
  saveParityWeek: mocks.save,
  isServerLedger: mocks.current,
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
  mocks.confirmed = true
  mocks.entries = []
  mocks.invalid = []
  mocks.current.mockReset().mockResolvedValue(true)
  mocks.save.mockReset().mockResolvedValue(undefined)
  mocks.weeks = { parityWeeks: [], loaded: true, confirmed: true, denied: false }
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

describe('the weekly comparison', () => {
  const box = () => host.querySelector('[data-testid="retirement"]')
  const note = () => host.querySelector('[data-testid="parity-saved"]')?.textContent
  const rerender = () =>
    act(() =>
      root.render(
        <MemoryRouter>
          <ImportParity />
        </MemoryRouter>,
      ),
    )
  beforeEach(() => {
    mocks.here = [item('SCR-01')]
    mocks.imported = { importedAt: { toMillis: () => 1 }, movementCount: 0, fileName: 'a.xlsx' }
  })

  it('is not there before the import', async () => {
    mocks.imported = null
    await open(0)
    expect(box()).toBeNull()
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('records every file chosen once, with its differences', async () => {
    await open(0)
    rerender()
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(mocks.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ total: 1, matched: 1, moved: 0 }),
    )
    expect(note()).toContain('اتسجّلت')
    mocks.balance = 5
    await choose()
    expect(mocks.save).toHaveBeenCalledTimes(2)
    expect(mocks.save).toHaveBeenLastCalledWith(expect.objectContaining({ total: 1, matched: 0 }))
  })

  it('waits for the server to confirm the data, then records it', async () => {
    mocks.confirmed = false
    await open(0)
    expect(mocks.save).not.toHaveBeenCalled()
    expect(note()).toContain('لسه ما اتسجلتش')
    mocks.confirmed = true
    rerender()
    await flush()
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })

  it('records nothing while the server holds another ledger, or cannot be asked', async () => {
    mocks.current.mockResolvedValue(false)
    await open(0)
    expect(mocks.save).not.toHaveBeenCalled()
    expect(note()).toContain('لسه ما اتسجلتش')
    mocks.current.mockRejectedValue(new Error('offline'))
    mocks.entries = [{ id: 'e1' }]
    rerender()
    await flush()
    expect(mocks.save).not.toHaveBeenCalled()
    mocks.current.mockResolvedValue(true)
    mocks.entries = [{ id: 'e1' }, { id: 'e2' }]
    rerender()
    await flush()
    expect(mocks.current).toHaveBeenLastCalledWith(['e1', 'e2'])
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })

  it('does not ask to wait for a document it cannot read', async () => {
    mocks.invalid = [{ collection: 'entries', id: 'e1', message: 'x' }]
    await open(0)
    expect(mocks.current).not.toHaveBeenCalled()
    expect(note()).toContain('مش كاملة')
  })

  it('says so when it was refused, and when the rules are older', async () => {
    mocks.save.mockRejectedValue(new Error('refused'))
    await open(0)
    expect(note()).toContain('ما اتسجلتش')
    mocks.save.mockClear()
    mocks.weeks = { parityWeeks: [], loaded: false, confirmed: false, denied: true }
    await choose()
    expect(mocks.save).not.toHaveBeenCalled()
    expect(note()).toContain('قواعد السيرفر قديمة')
  })

  it('shows the count, the weeks, and when the workbook can go', async () => {
    const week = (id: string, moved: number, matched = 97) => ({
      id,
      day: id,
      total: 97,
      matched,
      moved,
    })
    const rows = [
      week('2026-10-03', 1, 94),
      week('2026-10-10', 2),
      week('2026-10-17', 3),
      week('2026-10-24', 4),
    ]
    mocks.weeks = { parityWeeks: rows, loaded: true, confirmed: true, denied: false }
    await open(0)
    expect(box()?.textContent).toContain('3 من 4')
    expect(box()?.textContent).toContain('فرق في 3 أصناف')
    expect(box()?.textContent).toContain('لسه ما قارنتش الأسبوع ده')
    mocks.weeks = { ...mocks.weeks, parityWeeks: [...rows, week('2026-10-31', 5)] }
    rerender()
    expect(box()?.textContent).toContain('4 من 4')
    // The last one is weeks old.
    expect(box()?.textContent).toContain('مطابقة لحد 31/10/2026')
  })
})
