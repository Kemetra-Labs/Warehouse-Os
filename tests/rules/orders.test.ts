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

const order = (over: Record<string, unknown> = {}) => ({
  itemCode: 'SCR-01',
  qty: 5,
  orderedOn: '2026-10-12',
  known: ['r1'],
  ...over,
})

describe('orders', () => {
  it('lets the owner write one, replace, read and delete it', async () => {
    const ref = doc(ownerDb(env), 'orders/SCR-01')
    await assertSucceeds(setDoc(ref, order()))
    await assertSucceeds(setDoc(ref, order({ qty: 99_999 })))
    await assertSucceeds(getDoc(ref))
    await assertSucceeds(deleteDoc(ref))
  })

  it('lets nobody else write one, valid as it is', async () => {
    await assertSucceeds(setDoc(doc(ownerDb(env), 'orders/SCR-01'), order()))
    for (const who of [env.unauthenticatedContext(), env.authenticatedContext('someone-else')]) {
      const db = who.firestore()
      await assertFails(setDoc(doc(db, 'orders/SCR-02'), order({ itemCode: 'SCR-02' })))
      await assertFails(setDoc(doc(db, 'orders/SCR-01'), order({ qty: 6 })))
    }
  })

  it.each([
    ['of another item', order({ itemCode: 'SCR-02' })],
    ['for nothing', order({ qty: 0 })],
    ['for half a piece', order({ qty: 1.5 })],
    ['for too many', order({ qty: 100_000 })],
    ['without a day', order({ orderedOn: null })],
    ['without the receipts known', order({ known: null })],
    ['with too many of them', order({ known: Array.from({ length: 501 }, (_, i) => `r${i}`) })],
    ['with another field', order({ extra: 1 })],
  ])('refuses one %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), 'orders/SCR-01'), data))
  })
})
