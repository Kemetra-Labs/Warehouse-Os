import { beforeEach, expect, it, vi } from 'vitest'
import { isServerLedger } from '../../../src/data/repos/parityWeeks'

const mocks = vi.hoisted(() => ({ calls: [] as string[], ids: new Set<string>() }))
vi.mock('../../../src/data/firebase', () => ({
  getFirebase: () => ({ db: {} }),
  waitForWrites: async () => void mocks.calls.push('waited'),
}))
vi.mock('../../../src/data/repos/importStore', () => ({
  serverIds: async (name: string) => {
    mocks.calls.push(name)
    return mocks.ids
  },
}))

beforeEach(() => {
  mocks.calls.length = 0
  mocks.ids = new Set(['a', 'b'])
})

it('knows its ledger from one with a document more, less or other, after its own writes', async () => {
  await expect(isServerLedger(['b', 'a'])).resolves.toBe(true)
  expect(mocks.calls).toEqual(['waited', 'entries'])
  await expect(isServerLedger(['a'])).resolves.toBe(false)
  await expect(isServerLedger(['a', 'b', 'c'])).resolves.toBe(false)
  await expect(isServerLedger(['a', 'c'])).resolves.toBe(false)
})
