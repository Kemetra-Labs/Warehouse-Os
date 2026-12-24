// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, setDoc, writeBatch } from 'firebase/firestore'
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

const ID = 'SCR-01_2026-10-12'
const past = (over: Record<string, unknown> = {}) => ({
  id: ID,
  itemCode: 'SCR-01',
  qty: 5,
  orderedOn: '2026-10-12',
  known: ['r1'],
  closedOn: '2026-11-01',
  gaveUp: false,
  ...over,
})

describe('orders put away', () => {
  it('lets the owner put one away with the order that takes its place, from both devices', async () => {
    const db = ownerDb(env)
    for (const closedOn of ['2026-11-01', '2026-11-02']) {
      const batch = writeBatch(db)
      batch.set(doc(db, 'orders/SCR-01'), {
        itemCode: 'SCR-01',
        qty: 3,
        orderedOn: closedOn,
        known: [],
      })
      batch.set(doc(db, `pastOrders/${ID}`), past({ closedOn }))
      await assertSucceeds(batch.commit())
    }
    await assertSucceeds(getDoc(doc(db, `pastOrders/${ID}`)))
    await assertSucceeds(deleteDoc(doc(db, `pastOrders/${ID}`)))
  })

  it('lets nobody else write one, valid as it is', async () => {
    for (const who of [env.unauthenticatedContext(), env.authenticatedContext('someone-else')]) {
      await assertFails(setDoc(doc(who.firestore(), `pastOrders/${ID}`), past()))
    }
  })

  it.each([
    ['under another id', past({ id: 'other' })],
    ['of another item', past({ itemCode: 'SCR-02' })],
    ['for nothing', past({ qty: 0 })],
    ['without the day it was asked for', past({ orderedOn: null })],
    ['without the day it was put away', past({ closedOn: null })],
    ['without the receipts known', past({ known: null })],
    ['that does not say how it ended', past({ gaveUp: null })],
    ['with another field', past({ extra: 1 })],
  ])('refuses one %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), `pastOrders/${ID}`), data))
  })
})
