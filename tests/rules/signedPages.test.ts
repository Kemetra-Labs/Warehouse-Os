// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { PAGE_LIMIT } from '../../src/domain/invoicePages'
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
const page = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  docId: 'r1',
  at: 1_766_534_400_000,
  ...over,
})
const file = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  docId: 'r1',
  image: ofSize(100),
  updatedAt: serverTimestamp(),
  ...over,
})

describe('photos of a signed paper', () => {
  it('lets the owner write a page with the largest picture, read it and delete it, never change it', async () => {
    const db = ownerDb(env)
    const batch = writeBatch(db)
    batch.set(doc(db, 'signedFiles/p1'), file({ image: ofSize(PAGE_LIMIT) }))
    batch.set(doc(db, 'signedPages/p1'), page())
    await assertSucceeds(batch.commit())
    await assertSucceeds(getDoc(doc(db, 'signedFiles/p1')))
    await assertFails(setDoc(doc(db, 'signedPages/p1'), page({ docId: 'r2' })))
    await assertFails(setDoc(doc(db, 'signedFiles/p1'), file()))
    await assertSucceeds(deleteDoc(doc(db, 'signedPages/p1')))
    await assertSucceeds(deleteDoc(doc(db, 'signedFiles/p1')))
    // The other device may have deleted it already.
    await assertSucceeds(deleteDoc(doc(db, 'signedPages/p1')))
  })

  it('refuses a page whose picture is not there', async () => {
    await assertFails(setDoc(doc(ownerDb(env), 'signedPages/p1'), page()))
  })

  it.each([
    ['of no document', page({ docId: '' })],
    ['under another id', page({ id: 'p2' })],
    ['without a time', page({ at: 'today' })],
    ['with another field', page({ extra: 1 })],
  ])('refuses a page %s', async (_name, data) => {
    await assertSucceeds(setDoc(doc(ownerDb(env), 'signedFiles/p1'), file()))
    await assertFails(setDoc(doc(ownerDb(env), 'signedPages/p1'), data))
  })

  it.each([
    ['too large', file({ image: ofSize(PAGE_LIMIT + 1) })],
    ['not a JPEG', file({ image: 'data:text/html;base64,AAAA' })],
    ['missing', file({ image: null })],
    ['under another id', file({ id: 'p2' })],
    ['of no document', file({ docId: null })],
    ['with a time of its own', file({ updatedAt: new Date(0) })],
  ])('refuses a picture that is %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), 'signedFiles/p1'), data))
  })
})
