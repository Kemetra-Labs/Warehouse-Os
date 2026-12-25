import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackupFolderProvider } from '../../../src/app/BackupFolderProvider'
import type { FolderRecord, FolderRecords } from '../../../src/data/folderRecord'
import { PICTURES_FOLDER } from '../../../src/data/saveToFolder'
import { FolderBackupNotice } from '../../../src/ui/components/FolderBackupNotice'
import { FolderBackup } from '../../../src/ui/screens/FolderBackup'
import { buttonByText, click } from '../../helpers/dom'
import { FakeFolder } from '../../helpers/fakeFolder'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  backup: {} as Record<string, unknown>,
  read: vi.fn(),
  markBackupDone: vi.fn(),
  build: vi.fn(),
}))
vi.mock('../../../src/ui/useBackupData', () => ({ useBackupData: () => mocks.backup }))
vi.mock('../../../src/data/repos/invoicePages', () => ({ readInvoiceFile: mocks.read }))
vi.mock('../../../src/data/repos/settings', () => ({ markBackupDone: mocks.markBackupDone }))
vi.mock('../../../src/excel/backup', () => ({ backupFile: mocks.build }))

const FILE = /^نسخة-احتياطية-\d{4}-\d{2}-\d{2}\.xlsx$/
const PAGE = { id: 'p1', receiptId: 'r1', fileId: 'p1', at: 1 }

let host: HTMLDivElement
let root: Root
let kept: FolderRecord | null
const records: FolderRecords = {
  read: () => Promise.resolve(kept),
  write: (r) => Promise.resolve(void (kept = r)),
  clear: () => Promise.resolve(void (kept = null)),
}

function setBackup(over: Record<string, unknown> = {}): void {
  mocks.backup = {
    data: {
      items: [{}],
      movements: [],
      receipts: [{ id: 'r1', supplier: 'شركة', invoiceNo: '7' }],
      stored: { entries: [{}, {}], invoicePages: [PAGE] },
    },
    confirmed: true,
    complete: true,
    ...over,
  }
}

/** Lets the save start and run to its end. */
async function settle(): Promise<void> {
  // Twice: what the first starts is drawn, and can start its own timer, only at its end.
  for (let i = 0; i < 2; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
  }
}

async function open(): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <BackupFolderProvider records={records}>
          <section data-testid="home">
            <FolderBackupNotice />
          </section>
          <FolderBackup />
        </BackupFolderProvider>
      </MemoryRouter>,
    ),
  )
  await settle()
}

const home = (): string => host.querySelector('[data-testid="home"]')?.textContent ?? ''
const status = (): string => host.querySelector('[data-testid="folder-status"]')?.textContent ?? ''
const recordOf = (dir: FakeFolder): FolderRecord => ({
  dir: dir.asHandle,
  last: null,
  savedAt: null,
})

beforeEach(() => {
  vi.useFakeTimers()
  kept = null
  setBackup()
  mocks.read.mockReset().mockResolvedValue({ url: `data:image/jpeg;base64,${btoa('pic')}` })
  mocks.markBackupDone.mockReset().mockResolvedValue(undefined)
  mocks.build.mockReset().mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]) })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the backup in a folder', () => {
  it('is not offered where the browser cannot open a folder', async () => {
    await open()
    expect(host.textContent).toBe('')
  })

  it('saves the workbook and the invoice photos once a folder is chosen, and remembers it', async () => {
    const dir = new FakeFolder('نسخ المخزن')
    vi.stubGlobal('showDirectoryPicker', vi.fn().mockResolvedValue(dir))
    await open()
    expect(mocks.build).not.toHaveBeenCalled()
    click(buttonByText(host, 'اختار الفولدر'))
    await settle()
    expect([...dir.files.keys()]).toEqual([expect.stringMatching(FILE)])
    expect([...dir.folders.get(PICTURES_FOLDER)!.files.keys()]).toEqual([
      'شركة فاتورة 7 ورقة 1 p1.jpg',
    ])
    expect(kept).toMatchObject({ dir, last: { entries: 2 } })
    expect(mocks.markBackupDone).toHaveBeenCalledOnce()
    expect(host.textContent).toContain('نسخ المخزن')
    expect(status()).toContain('اتحفظت')
    expect(home()).toBe('')
  })

  it('changes nothing when the person closes the question', async () => {
    const closed = new DOMException('closed', 'AbortError')
    vi.stubGlobal('showDirectoryPicker', vi.fn().mockRejectedValue(closed))
    await open()
    click(buttonByText(host, 'اختار الفولدر'))
    await settle()
    expect(kept).toBeNull()
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('saves by itself, once, each time the app opens', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const dir = new FakeFolder('نسخ')
    kept = recordOf(dir)
    await open()
    await settle()
    expect(mocks.build).toHaveBeenCalledOnce()
    act(() => root.unmount())
    root = createRoot(host)
    await open()
    expect(mocks.build).toHaveBeenCalledTimes(2)
    expect(dir.files.size).toBe(1)
  })

  it('asks on the home screen when the browser wants the permission again', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const dir = new FakeFolder('نسخ')
    dir.permission = 'prompt'
    kept = recordOf(dir)
    await open()
    expect(mocks.build).not.toHaveBeenCalled()
    expect(home()).toContain('نسخ')
    click(buttonByText(host.querySelector('[data-testid="home"]')!, 'اسمح بالحفظ'))
    await settle()
    expect(dir.files.size).toBe(1)
    expect(home()).toBe('')
  })

  it('waits for the server, and never saves an empty store', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const dir = new FakeFolder('نسخ')
    kept = recordOf(dir)
    setBackup({ confirmed: false, complete: false })
    await open()
    expect(mocks.build).not.toHaveBeenCalled()
    expect(status()).toContain('مستني')
    setBackup({ data: { items: [], movements: [], receipts: [], stored: { entries: [] } } })
    await open()
    expect(mocks.build).not.toHaveBeenCalled()
  })

  it('saves what is confirmed, and again once the waiting documents have gone', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const dir = new FakeFolder('نسخ')
    kept = recordOf(dir)
    setBackup({ complete: false })
    await open()
    expect(dir.files.size).toBe(1)
    expect(mocks.markBackupDone).not.toHaveBeenCalled()
    setBackup()
    await open()
    expect(mocks.build).toHaveBeenCalledTimes(2)
    expect(mocks.markBackupDone).toHaveBeenCalledOnce()
    expect(dir.files.size).toBe(1)
  })

  it('says on the home screen when the folder cannot be written, and tries again when asked', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const dir = new FakeFolder('فلاشة')
    dir.broken = new DOMException('gone', 'NotFoundError')
    kept = recordOf(dir)
    await open()
    expect(mocks.build).toHaveBeenCalledOnce()
    expect(home()).toContain('فلاشة')
    expect(mocks.markBackupDone).not.toHaveBeenCalled()
    dir.broken = null
    click(buttonByText(host.querySelector('[data-testid="home"]')!, 'جرّب تاني'))
    await settle()
    expect(dir.files.size).toBe(1)
    expect(home()).toBe('')
  })

  it('says how many photos are still to come when the network goes', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    kept = recordOf(new FakeFolder('نسخ'))
    mocks.read.mockResolvedValue('offline')
    await open()
    expect(status()).toContain('باقي 1')
  })

  it('stops when told to, and leaves the files', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const dir = new FakeFolder('نسخ')
    kept = recordOf(dir)
    await open()
    click(buttonByText(host, 'وقّف الحفظ التلقائي'))
    await settle()
    expect(kept).toBeNull()
    expect(dir.files.size).toBe(1)
    expect(buttonByText(host, 'اختار الفولدر')).not.toBeNull()
  })
})
