import { beforeEach, expect, it, vi } from 'vitest'
import { createImportStore } from '../../../src/data/repos/importStore'
import { createRestoreStore } from '../../../src/data/repos/restoreStore'

const mocks = vi.hoisted(() => ({
  current: undefined as unknown,
  set: vi.fn(),
  calls: [] as string[],
}))
vi.mock('../../../src/data/firebase', () => ({
  getFirebase: () => ({ db: {} }),
  waitForWrites: async () => {
    await Promise.resolve()
    mocks.calls.push('waited')
  },
}))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: () => 'settings/app',
  collection: (_db: unknown, name: string) => name,
  getDocsFromServer: (name: string) => {
    mocks.calls.push(name)
    return Promise.resolve({ docs: [] })
  },
  getDocFromServer: () => {
    mocks.calls.push('settings')
    return Promise.resolve({ exists: () => false, data: () => undefined })
  },
  arrayUnion: (...ids: string[]) => ({ union: ids }),
  runTransaction: (_db: unknown, run: (tx: unknown) => Promise<void>) =>
    run({ get: () => Promise.resolve({ data: () => mocks.current }), set: mocks.set }),
}))

beforeEach(() => mocks.set.mockReset())

it('keeps a setting another device saved after the restore was planned', async () => {
  mocks.current = { coverageMonths: 3, defaultReorder: null }
  await createRestoreStore().mergeSettings({
    coverageMonths: 2,
    defaultReorder: 7,
    addExportedIds: ['m1'],
  })
  expect(mocks.set).toHaveBeenCalledExactlyOnceWith(
    'settings/app',
    { defaultReorder: 7, lastLedgerExportedIds: { union: ['m1'] } },
    { merge: true },
  )
})

it('writes nothing when every setting was filled meanwhile', async () => {
  mocks.current = { coverageMonths: 3 }
  await createRestoreStore().mergeSettings({ coverageMonths: 2, addExportedIds: [] })
  expect(mocks.set).not.toHaveBeenCalled()
})

it('reads what is there, for both, only after what a cut-off run left has been answered', async () => {
  mocks.calls.length = 0
  await createRestoreStore().existing()
  expect(mocks.calls[0]).toBe('waited')
  expect(mocks.calls).toHaveLength(11)
  mocks.calls.length = 0
  await expect(createImportStore().readImportMark()).resolves.toBeNull()
  expect(mocks.calls).toEqual(['waited', 'settings'])
})
