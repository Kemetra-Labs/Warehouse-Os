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

const settlement = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  receiptId: 'r1',
  itemCode: 'SCR-01',
  supplier: 'شركة الأمل',
  deliveryNo: 'D-1',
  kind: 'credit',
  qty: 2,
  day: '2026-10-20',
  ref: 'CN-9',
  ...over,
})

describe('settlements', () => {
  it('lets the owner write one once, read it and delete it', async () => {
    const ref = doc(ownerDb(env), 'settlements/s1')
    await assertSucceeds(setDoc(ref, settlement()))
    await assertFails(setDoc(ref, settlement({ qty: 3 })))
    await assertSucceeds(getDoc(ref))
    await assertSucceeds(deleteDoc(ref))
  })

  it('lets nobody else write or delete one', async () => {
    await assertSucceeds(setDoc(doc(ownerDb(env), 'settlements/s1'), settlement()))
    for (const who of [env.unauthenticatedContext(), env.authenticatedContext('someone-else')]) {
      const db = who.firestore()
      await assertFails(setDoc(doc(db, 'settlements/s2'), settlement({ id: 's2' })))
      await assertFails(deleteDoc(doc(db, 'settlements/s1')))
    }
  })

  it.each([
    ['under another id', settlement({ id: 's2' })],
    ['of no receipt', settlement({ receiptId: '' })],
    ['of an unknown kind', settlement({ kind: 'forgot' })],
    ['for nothing', settlement({ qty: 0 })],
    ['for half a piece', settlement({ qty: 1.5 })],
    ['without a day', settlement({ day: 'today' })],
    ['that says nothing', settlement({ ref: '' })],
    ['with too long a reason', settlement({ ref: 'ا'.repeat(101) })],
    ['with another field', settlement({ extra: 1 })],
  ])('refuses one %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), 'settlements/s1'), data))
  })
})
