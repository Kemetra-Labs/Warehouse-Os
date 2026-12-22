// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { LARGE_LIMIT, SMALL_LIMIT } from '../../src/domain/photos'
import { createEnv, ownerDb } from './helpers'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await createEnv()
})
afterAll(async () => {
  await env.cleanup()
})
beforeEach(async () => {
  await env.clearFirestore()
})

const JPEG = 'data:image/jpeg;base64,'
const ofSize = (n: number): string => JPEG + 'A'.repeat(n - JPEG.length)
const photo = (over: Record<string, unknown>) => ({
  itemCode: 'SCR-01',
  version: 'v1',
  updatedAt: serverTimestamp(),
  ...over,
})

describe('item photos', () => {
  it('lets the owner write both sizes together, replace, read and delete them', async () => {
    const db = ownerDb(env)
    for (let i = 0; i < 2; i += 1) {
      const batch = writeBatch(db)
      batch.set(doc(db, 'photos/SCR-01'), photo({ small: ofSize(SMALL_LIMIT) }))
      batch.set(doc(db, 'photoFiles/SCR-01'), photo({ large: ofSize(LARGE_LIMIT) }))
      await assertSucceeds(batch.commit())
    }
    await assertSucceeds(getDoc(doc(db, 'photos/SCR-01')))
    await assertSucceeds(deleteDoc(doc(db, 'photos/SCR-01')))
    await assertSucceeds(deleteDoc(doc(db, 'photoFiles/SCR-01')))
  })

  it.each([
    ['too large', photo({ small: ofSize(SMALL_LIMIT + 1) })],
    ['not a JPEG', photo({ small: 'data:text/html;base64,AAAA' })],
    ['of another item', photo({ small: ofSize(100), itemCode: 'SCR-02' })],
    ['with another field', photo({ small: ofSize(100), extra: 1 })],
    ['with a time of its own', photo({ small: ofSize(100), updatedAt: new Date(0) })],
    ['without a version', photo({ small: ofSize(100), version: null })],
    ['empty', photo({})],
  ])('refuses a photo that is %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), 'photos/SCR-01'), data))
  })
})
