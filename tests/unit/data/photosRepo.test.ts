import { expect, it, vi } from 'vitest'
import { readLargePhoto } from '../../../src/data/repos/photos'

const large = 'data:image/jpeg;base64,l'
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: () => 'photoFiles/SCR-01',
  getDoc: () => Promise.resolve({ data: () => ({ itemCode: 'SCR-01', version: 'old', large }) }),
}))

it('never gives the cached large photo of an earlier version', async () => {
  expect(await readLargePhoto('SCR-01', 'old')).toBe(large)
  expect(await readLargePhoto('SCR-01', 'new')).toBeNull()
})
