import { beforeEach, expect, it, vi } from 'vitest'
import { createRestoreStore } from '../../../src/data/repos/restoreStore'

const mocks = vi.hoisted(() => ({ current: undefined as unknown, set: vi.fn() }))
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: () => 'settings/app',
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
