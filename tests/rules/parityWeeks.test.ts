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

const PATH = 'parityWeeks/2026-12-19'
const week = (over: Record<string, unknown> = {}) => ({
  id: '2026-12-19',
  day: '2026-12-22',
  total: 97,
  matched: 95,
  moved: 12,
  ...over,
})

describe('parityWeeks', () => {
  it('lets the owner write one, compare again in the week, and never delete it', async () => {
    const ref = doc(ownerDb(env), PATH)
    await assertSucceeds(setDoc(ref, week()))
    await assertSucceeds(setDoc(ref, week({ day: '2026-12-24', matched: 97 })))
    await assertSucceeds(getDoc(ref))
    await assertFails(deleteDoc(ref))
  })

  it('lets nobody else write one', async () => {
    for (const who of [env.unauthenticatedContext(), env.authenticatedContext('someone-else')]) {
      await assertFails(setDoc(doc(who.firestore(), PATH), week()))
    }
  })

  it.each([
    ['another id', { id: '2026-12-26' }],
    ['more matched than compared', { matched: 98 }],
    ['a day that is no day', { day: 'today' }],
    ['a count that is no number', { moved: '12' }],
    ['a field it does not know', { note: 'x' }],
  ])('refuses %s', async (_name, over) => {
    await assertFails(setDoc(doc(ownerDb(env), PATH), week(over)))
  })
})
