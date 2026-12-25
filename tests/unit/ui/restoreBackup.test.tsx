import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import ExcelJS from 'exceljs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../src/data/convert'
import type { PlannedOp } from '../../../src/data/importWriter'
import type { RestoreStore, SettingsPatch } from '../../../src/data/restoreWriter'
import { project, type StoredEntry } from '../../../src/domain/entry'
import type { InvoicePage } from '../../../src/domain/invoicePages'
import { draftSchema, entrySchema } from '../../../src/domain/types'
import { backupFile, DATA_SHEET, type BackupData } from '../../../src/excel/backup'
import { RestoreBackup } from '../../../src/ui/screens/RestoreBackup'
import { buttonByText, click, flush } from '../../helpers/dom'
import { item, mov, ts } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const live = vi.hoisted(() => ({ items: [] as unknown[], entries: [] as unknown[] }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => ({ stored: live }) }))
vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', user: { uid: 'owner-uid' } } }),
}))

const entryOf = (id: string, over: Record<string, unknown>): StoredEntry => {
  const { postedAt: _p, id: _i, ...m1 } = mov({ id: 'r1-L1', itemCode: 'SCR-01' })
  const { postedAt: _q, id: _j, ...m2 } = mov({ id: 'r1-L2', itemCode: 'SCR-02' })
  return {
    ...entrySchema.parse({
      kind: 'manual',
      businessDate: '2026-10-12',
      postedAt: ts(Date.UTC(2026, 9, 12)),
      createdBy: 'someone',
      deviceId: 'dev',
      movements: [
        { ...m1, id: 'r1-L1' },
        { ...m2, id: 'r1-L2' },
      ],
      ...over,
    }),
    id,
  }
}

const SETTINGS = { ...DEFAULT_SETTINGS, lastLedgerExportedIds: ['r1-L1'] }

function dataOf(entries: StoredEntry[]): BackupData {
  const items = [item('SCR-01', { page: 1 }), item('SCR-02', { page: 2, gtins: [] })]
  const p = project({ items, entries, drafts: [] })
  return { ...p, stored: { items, entries, drafts: [], settings: SETTINGS } }
}

const DATA = dataOf([entryOf('r1', {})])

let host: HTMLDivElement
let root: Root
let committed: (readonly PlannedOp[])[]
let merged: SettingsPatch[]

function makeStore(
  existing: {
    items?: string[]
    entries?: string[]
    settings?: boolean
    pages?: InvoicePage[] | null
  } = {},
): RestoreStore {
  return {
    existing: () =>
      Promise.resolve({
        itemCodes: new Set(existing.items ?? []),
        entryIds: new Set(existing.entries ?? []),
        draftIds: new Set<string>(),
        settings: {
          fields: new Set(existing.settings ? ['coverageMonths', 'defaultReorder'] : []),
          exportedIds: new Set(existing.settings ? ['r1-L1'] : []),
        },
      }),
    invoicePages: () => Promise.resolve(existing.pages === undefined ? [] : existing.pages),
    signedPages: () => Promise.resolve(existing.pages === null ? null : []),
    mergeSettings: (patch) => {
      merged.push(patch)
      return Promise.resolve()
    },
    commit: (ops) => {
      committed.push(ops)
      return Promise.resolve()
    },
  }
}

async function mount(store: RestoreStore) {
  await act(async () => {
    root.render(<RestoreBackup makeStore={() => store} />)
  })
}

async function pick(bytes: Uint8Array | ArrayBuffer): Promise<void> {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement
  const file = new File([bytes as BlobPart], 'نسخة.xlsx')
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
  await flush()
}

beforeEach(() => {
  committed = []
  merged = []
  live.items = []
  live.entries = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('RestoreBackup', () => {
  it('shows what would be restored, writes nothing until the button, then restores', async () => {
    await mount(makeStore())
    await pick((await backupFile(DATA, '2026-10-12')).bytes)
    const summary = host.querySelector('[data-testid="restore-summary"]')!
    expect(summary.textContent).toContain('أصناف هتتضاف: 2')
    expect(summary.textContent).toContain('حركات هتتضاف: 2')
    expect(committed).toEqual([])

    click(buttonByText(host, 'استعد دلوقتي'))
    await flush()
    await flush()
    expect(host.querySelector('[data-testid="restore-done"]')?.textContent).toContain(
      'اتستعاد 2 صنف و2 حركة',
    )
    const ops = committed.flat()
    expect(ops.map((o) => o.id)).toEqual(['SCR-01', 'SCR-02', 'r1'])
    expect(ops.find((o) => o.id === 'r1')?.data).toMatchObject({ createdBy: 'owner-uid' })
    expect(merged).toEqual([expect.objectContaining({ addExportedIds: ['r1-L1'] })])
  })

  it('leaves what already exists alone, and offers nothing when everything is there', async () => {
    await mount(makeStore({ items: ['SCR-01', 'SCR-02'], entries: ['r1'], settings: true }))
    await pick((await backupFile(DATA, '2026-10-12')).bytes)
    expect(host.querySelector('[data-testid="restore-summary"]')?.textContent).toContain(
      'موجود قبل كده: 2',
    )
    expect(buttonByText(host, 'مفيش حاجة تتستعاد')?.disabled).toBe(true)
    expect(committed).toEqual([])
  })

  it('says so when drafts are all there is to restore', async () => {
    const draft = draftSchema.parse({
      kind: 'issue',
      status: 'draft',
      businessDate: '2026-10-12',
      createdBy: 'someone',
      rep: 'مندوب',
      permits: [],
      requested: [],
      issued: [],
      number: 1,
    })
    const data = { ...DATA, stored: { ...DATA.stored, drafts: [{ ...draft, id: 'd1' }] } }
    await mount(makeStore({ items: ['SCR-01', 'SCR-02'], entries: ['r1'], settings: true }))
    await pick((await backupFile(data, '2026-10-12')).bytes)
    expect(host.querySelector('[data-testid="restore-summary"]')?.textContent).toContain(
      'مسودات هتتضاف: 1',
    )
    click(buttonByText(host, 'استعد دلوقتي'))
    await flush()
    await flush()
    expect(host.querySelector('[data-testid="restore-done"]')?.textContent).toContain('1 مسودة')
  })

  it('refuses a file with problems, lists them, and writes nothing', async () => {
    await mount(makeStore())
    const bad = dataOf([entryOf('cancel-zz', { kind: 'cancel', target: 'zz', reason: 'x' })])
    await pick((await backupFile(bad, '2026-10-12')).bytes)
    const errors = host.querySelector('[data-testid="restore-errors"]')
    expect(errors?.textContent).toContain('cancel-zz')
    expect(host.querySelector('[data-testid="restore-summary"]')).toBeNull()
    expect(committed).toEqual([])
  })

  it('says that the file is whole, and what each item and balance becomes', async () => {
    live.items = [item('SCR-01', { page: 1, nameAr: 'اسم جديد' })]
    live.entries = [entryOf('r7', {})]
    await mount(makeStore({ items: ['SCR-01'], entries: ['r7'], settings: true }))
    await pick((await backupFile(DATA, '2026-10-12')).bytes)
    expect(host.querySelector('[data-testid="restore-sound"]')).not.toBeNull()
    const text = host.querySelector('[data-testid="restore-changes"]')?.textContent
    expect(text).toContain('أرصدة هتتغيّر (1)')
    expect(text).toContain('اسم جديد (SCR-01): من 5 إلى 10')
    expect(text).toContain('الأصناف اللي هتتضاف (1)')
    expect(text).toContain('المستندات اللي هتتضاف (1)')
    expect(text).toContain('الاسم بالعربي: في البرنامج اسم جديد، وفي النسخة صنف SCR-01')
    expect(text).toContain('مستندات في البرنامج ومش في النسخة: 1')
  })

  it('restores a file that lost rows only after that was read and accepted', async () => {
    const book = new ExcelJS.Workbook()
    await book.xlsx.load((await backupFile(DATA, '2026-10-12')).bytes.buffer as ArrayBuffer)
    const sheet = book.getWorksheet(DATA_SHEET)!
    sheet.spliceRows(3, 1)
    await mount(makeStore())
    await pick((await book.xlsx.writeBuffer()) as ArrayBuffer)
    const doubts = host.querySelector('[data-testid="restore-doubts"]')
    expect(doubts?.textContent).toContain('الأصناف: المفروض 2، والموجود في الملف 1')
    expect(buttonByText(host, 'استعد دلوقتي')?.disabled).toBe(true)
    click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    expect(buttonByText(host, 'استعد دلوقتي')?.disabled).toBe(false)
  })

  it('says so when the file is not a backup', async () => {
    await mount(makeStore())
    await pick(new Uint8Array([1, 2, 3, 4]))
    expect(host.querySelector('[data-testid="restore-errors"]')?.textContent).toMatch(
      /مش (ملف|نسخة)/,
    )
  })

  it('keeps the button, and says it can be run again, when the write stops halfway', async () => {
    const store = makeStore()
    store.commit = () => Promise.reject(new Error('offline'))
    await mount(store)
    await pick((await backupFile(DATA, '2026-10-12')).bytes)
    click(buttonByText(host, 'استعد دلوقتي'))
    await flush()
    await flush()
    expect(host.querySelector('[data-testid="restore-errors"]')?.textContent).toContain(
      'اضغط استعادة تاني',
    )
    expect(buttonByText(host, 'استعد دلوقتي')).not.toBeNull()
  })

  describe('with photos of invoices', () => {
    const page = (id: string): InvoicePage => ({ id, receiptId: 'r1', fileId: id, at: 1 })
    const DATA_WITH = {
      ...DATA,
      stored: { ...DATA.stored, invoicePages: [page('p1'), page('p2')] },
    }
    const ALL = { items: ['SCR-01', 'SCR-02'], entries: ['r1'], settings: true }
    const box = () => host.querySelector('[data-testid="restore-pictures"]')
    const pickFolder = async (names: string[]): Promise<void> => {
      const input = host.querySelector('input[webkitdirectory]') as HTMLInputElement
      const files = names.map((n) => new File(['pic'], n))
      Object.defineProperty(input, 'files', { value: files, configurable: true })
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await flush()
    }
    /** Reading a picture takes real time. */
    const done = () =>
      vi.waitFor(async () => {
        await flush()
        expect(host.querySelector('[data-testid="restore-done"]')).not.toBeNull()
      })

    it('puts them back from the folder, also when nothing else is missing', async () => {
      await mount(makeStore(ALL))
      await pick((await backupFile(DATA_WITH, '2026-10-12')).bytes)
      expect(box()?.textContent).toContain('2')
      expect(buttonByText(host, 'مفيش حاجة تتستعاد')?.disabled).toBe(true)
      await pickFolder(['نسخة.xlsx', 'شركة فاتورة 7 ورقة 1 p1.jpg'])
      expect(box()?.textContent).toContain('هترجع 1')
      expect(box()?.textContent).toContain('1 صورة مش موجودة في الفولدر')
      click(buttonByText(host, 'استعد دلوقتي'))
      await done()
      expect(committed.flat().map((o) => `${o.collection}/${o.id}`)).toEqual([
        'invoiceFiles/p1',
        'invoicePages/p1',
      ])
      expect(host.querySelector('[data-testid="restore-done"]')?.textContent).toContain(
        '1 صورة فاتورة',
      )
      expect(host.textContent).toContain('1 صورة ما رجعتش')
    })

    it('puts the photos of signed papers back from the same folder', async () => {
      const signedPages = [{ id: 's1', docId: 'r1', at: 1 }]
      const both = { ...DATA_WITH, stored: { ...DATA_WITH.stored, signedPages } }
      await mount(makeStore(ALL))
      await pick((await backupFile(both, '2026-10-12')).bytes)
      expect(box()?.textContent).toContain('صور الورق الموقّع في النسخة: 1')
      await pickFolder(['p1.jpg', 'p2.jpg', 'استلام ورقة 1 s1.jpg'])
      click(buttonByText(host, 'استعد دلوقتي'))
      await done()
      const ids = committed.flat().map((o) => `${o.collection}/${o.id}`)
      expect(ids.slice(-2)).toEqual(['signedFiles/s1', 'signedPages/s1'])
      expect(host.querySelector('[data-testid="restore-done"]')?.textContent).toContain(
        '2 صورة فاتورة و1 صورة ورقة موقّعة',
      )
    })

    it('asks what is there again before writing: a cut-off run may have left some', async () => {
      const store = makeStore(ALL)
      await mount(store)
      await pick((await backupFile(DATA_WITH, '2026-10-12')).bytes)
      await pickFolder(['p1.jpg', 'p2.jpg'])
      store.invoicePages = () => Promise.resolve([page('p1')])
      click(buttonByText(host, 'استعد دلوقتي'))
      await done()
      expect(committed.flat().map((o) => o.id)).toEqual(['p2', 'p2'])
    })

    it('says so when the rules do not take them yet', async () => {
      await mount(makeStore({ ...ALL, pages: null }))
      await pick((await backupFile(DATA_WITH, '2026-10-12')).bytes)
      expect(box()?.textContent).toContain('قواعد السيرفر قديمة')
      expect(host.querySelector('input[webkitdirectory]')).toBeNull()
    })
  })

  it('says that the network is gone while a write waits, and goes on when it is answered', async () => {
    const answers: (() => void)[] = []
    const store: RestoreStore = {
      ...makeStore(),
      commit: () => new Promise((resolve) => void answers.push(resolve)),
    }
    const stalled = () => host.querySelector('[data-testid="stalled"]')
    await mount(store)
    await pick((await backupFile(DATA, '2026-10-12')).bytes)
    vi.useFakeTimers()
    try {
      await act(async () => buttonByText(host, 'استعد دلوقتي')?.click())
      expect(stalled()).toBeNull()
      act(() => void vi.advanceTimersByTime(20_000))
      expect(stalled()?.textContent).toContain('النت مقطوع أو بطيء')
      // The first batch lands: it moves again, and the next one gets its own wait.
      await act(async () => answers.shift()?.())
      expect(stalled()).toBeNull()
      act(() => void vi.advanceTimersByTime(20_000))
      expect(stalled()).not.toBeNull()
      while (answers.length > 0) await act(async () => answers.shift()?.())
      expect(host.querySelector('[data-testid="restore-done"]')).not.toBeNull()
      expect(stalled()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
