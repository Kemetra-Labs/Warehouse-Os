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
  receiptId: 'r1',
  fileId: 'p1',
  at: 1_766_534_400_000,
  ...over,
})
const file = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  receiptId: 'r1',
  image: ofSize(100),
  updatedAt: serverTimestamp(),
  ...over,
})

describe('photos of an invoice', () => {
  it('lets the owner write a page with the largest picture, read it and delete it', async () => {
    const db = ownerDb(env)
    const batch = writeBatch(db)
    batch.set(doc(db, 'invoiceFiles/p1'), file({ image: ofSize(PAGE_LIMIT) }))
    batch.set(doc(db, 'invoicePages/p1'), page())
    await assertSucceeds(batch.commit())
    await assertSucceeds(getDoc(doc(db, 'invoiceFiles/p1')))
    await assertFails(setDoc(doc(db, 'invoicePages/p1'), page({ receiptId: 'r2' })))
    await assertFails(setDoc(doc(db, 'invoiceFiles/p1'), file()))
    await assertSucceeds(deleteDoc(doc(db, 'invoicePages/p1')))
    await assertSucceeds(deleteDoc(doc(db, 'invoiceFiles/p1')))
  })

  it('takes a delete of what the other device deleted already', async () => {
    const db = ownerDb(env)
    await assertSucceeds(deleteDoc(doc(db, 'invoicePages/none')))
    await assertSucceeds(deleteDoc(doc(db, 'invoiceFiles/none')))
  })

  it('keeps the photos of a cancelled receipt, and lets its copy borrow only what exists', async () => {
    const db = ownerDb(env)
    await env.withSecurityRulesDisabled(async (ctx) => {
      const admin = ctx.firestore()
      await setDoc(doc(admin, 'invoiceFiles/p1'), file())
      await setDoc(doc(admin, 'invoicePages/p1'), page())
      await setDoc(doc(admin, 'entries/cancel-r1'), { kind: 'cancel' })
    })
    await assertFails(deleteDoc(doc(db, 'invoicePages/p1')))
    await assertFails(deleteDoc(doc(db, 'invoiceFiles/p1')))
    const copy = page({ id: 'p2', receiptId: 'r2' })
    await assertSucceeds(setDoc(doc(db, 'invoicePages/p2'), copy))
    await assertSucceeds(deleteDoc(doc(db, 'invoicePages/p2')))
    await assertFails(setDoc(doc(db, 'invoicePages/p3'), { ...copy, id: 'p3', fileId: 'nope' }))
  })

  it.each([
    ['of no receipt', page({ receiptId: '' })],
    ['under another id', page({ id: 'p2' })],
    ['without a picture', page({ fileId: null })],
    ['without a time', page({ at: 'today' })],
    ['with another field', page({ extra: 1 })],
  ])('refuses a page %s', async (_name, data) => {
    await assertSucceeds(setDoc(doc(ownerDb(env), 'invoiceFiles/p1'), file()))
    await assertFails(setDoc(doc(ownerDb(env), 'invoicePages/p1'), data))
  })

  it.each([
    ['too large', file({ image: ofSize(PAGE_LIMIT + 1) })],
    ['not a JPEG', file({ image: 'data:text/html;base64,AAAA' })],
    ['missing', file({ image: null })],
    ['under another id', file({ id: 'p2' })],
    ['of no receipt', file({ receiptId: null })],
    ['with a time of its own', file({ updatedAt: new Date(0) })],
  ])('refuses a picture that is %s', async (_name, data) => {
    await assertFails(setDoc(doc(ownerDb(env), 'invoiceFiles/p1'), data))
  })
})
