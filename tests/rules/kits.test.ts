// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore'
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

const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ itemCode: `I-${i}`, qty: 1 }))
const kit = (over: Record<string, unknown> = {}) => ({
  id: 'k1',
  name: 'طقم فخذ',
  lines: lines(2),
  ...over,
})

describe('kits', () => {
  it('lets the owner write one, replace, read and delete it', async () => {
    const ref = doc(ownerDb(env), 'kits/k1')
    await assertSucceeds(setDoc(ref, kit()))
    await assertSucceeds(setDoc(ref, kit({ name: 'اسم تاني', lines: lines(50) })))
    await assertSucceeds(getDoc(ref))
    await assertSucceeds(deleteDoc(ref))
  })

  it('lets nobody else write one, valid as it is', async () => {
    await assertSucceeds(setDoc(doc(ownerDb(env), 'kits/k1'), kit()))
    for (const who of [env.unauthenticatedContext(), env.authenticatedContext('someone-else')]) {
      const db = who.firestore()
      await assertFails(setDoc(doc(db, 'kits/k2'), kit({ id: 'k2' })))
      await assertFails(setDoc(doc(db, 'kits/k1'), kit({ name: 'غيره' })))
      await assertFails(deleteDoc(doc(db, 'kits/k1')))
    }
  })

  it.each([
    ['under another id', kit({ id: 'k2' })],
    ['without a name', kit({ name: '' })],
    ['with a name too long', kit({ name: 'ا'.repeat(61) })],
    ['with no items', kit({ lines: [] })],
    ['with too many items', kit({ lines: lines(51) })],
    ['with no list', kit({ lines: null })],
    ['with another field', kit({ extra: 1 })],
  ])('refuses one %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), 'kits/k1'), data))
  })
})
