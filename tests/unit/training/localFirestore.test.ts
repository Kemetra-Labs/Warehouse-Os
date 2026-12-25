import { Timestamp } from 'firebase/firestore'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { project } from '../../../src/domain/entry'
import { cairoToday } from '../../../src/domain/dates'
import { hasValidCheckDigit } from '../../../src/domain/items'
import { entrySchema, itemSchema, settingsSchema } from '../../../src/domain/types'

const DB = {}

/** A page in training, over what the tab holds. */
const open = async () => {
  vi.resetModules()
  return import('../../../src/training/localFirestore')
}

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  sessionStorage.setItem('warehouse.training.on', 's1')
})

describe('the made-up store', () => {
  it('starts with documents the app can read, and no balance below zero', async () => {
    const fs = await open()
    const items = (await fs.getDocs(fs.collection(DB, 'items'))).docs.map((d) =>
      itemSchema.parse(d.data()),
    )
    const entries = (await fs.getDocs(fs.collection(DB, 'entries'))).docs.map((d) => ({
      ...entrySchema.parse(d.data()),
      id: d.id,
    }))
    settingsSchema.parse((await fs.getDoc(fs.doc(DB, 'settings', 'app'))).data())
    expect(items.every((i) => i.code.startsWith('TRN-'))).toBe(true)
    expect(items.flatMap((i) => i.gtins).every(hasValidCheckDigit)).toBe(true)

    const { movements, receipts, issueBatches } = project({ items, entries, drafts: [] })
    expect(receipts).toHaveLength(2)
    expect(issueBatches).toHaveLength(3)
    expect(movements.every((m) => m.businessDate <= cairoToday())).toBe(true)
    const balance = (code: string): number =>
      movements
        .filter((m) => m.itemCode === code)
        .reduce((n, m) => n + (m.type === 'صرف' ? -m.qty : m.qty), 0)
    expect(items.every((i) => balance(i.code) >= 0)).toBe(true)
    expect(balance('TRN-08')).toBe(0)
    expect(balance('TRN-07')).toBe(3)
  })

  it('goes on after a reload where it was', async () => {
    const before = await open()
    await before.setDoc(before.doc(DB, 'kits', 'k'), { id: 'k', at: before.serverTimestamp() })
    await before.deleteDoc(before.doc(DB, 'entries', 'none')).catch(() => undefined)
    const held = (await before.getDoc(before.doc(DB, 'kits', 'k'))).data()
    const after = await open()
    const again = (await after.getDoc(after.doc(DB, 'kits', 'k'))).data()
    expect(again?.at).toBeInstanceOf(Timestamp)
    expect((again?.at as Timestamp).toMillis()).toBe((held?.at as Timestamp).toMillis())
    const { size } = await after.getDocs(after.collection(DB, 'entries'))
    expect(size).toBe(5)
  })

  it('gives up kept pictures, never documents, when the tab is full', async () => {
    const fs = await open()
    await fs.setDoc(fs.doc(DB, 'invoiceFiles', 'f'), { image: 'jpeg' })
    const set = Storage.prototype.setItem
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      k: string,
      v: string,
    ) {
      if (Object.keys(sessionStorage).some((x) => x.includes('invoiceFiles'))) throw new Error()
      set.call(this, k, v)
    })
    await fs.setDoc(fs.doc(DB, 'kits', 'k'), { id: 'k' })
    full.mockRestore()
    const after = await open()
    expect((await after.getDoc(after.doc(DB, 'kits', 'k'))).exists()).toBe(true)
    expect((await after.getDoc(after.doc(DB, 'invoiceFiles', 'f'))).exists()).toBe(false)
  })

  it('still works when the tab is full', async () => {
    const fs = await open()
    await fs.getDocs(fs.collection(DB, 'items'))
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    await fs.setDoc(fs.doc(DB, 'kits', 'k'), { id: 'k' })
    full.mockRestore()
    expect((await fs.getDoc(fs.doc(DB, 'kits', 'k'))).exists()).toBe(true)
  })
})

describe('writes', () => {
  it('creates an entry once, and lets no draft come back over it', async () => {
    const fs = await open()
    const entry = fs.doc(DB, 'entries', 'e1')
    const draft = fs.doc(DB, 'drafts', 'e1')
    await fs.setDoc(draft, { kind: 'receipt' })
    const batch = fs.writeBatch(DB)
    batch.set(entry, { kind: 'receipt', postedAt: fs.serverTimestamp() })
    batch.delete(draft)
    await batch.commit()
    expect((await fs.getDoc(draft)).exists()).toBe(false)

    const denied = { code: 'permission-denied' }
    await expect(fs.setDoc(entry, { kind: 'issue' })).rejects.toMatchObject(denied)
    await expect(fs.updateDoc(entry, { kind: 'issue' })).rejects.toMatchObject(denied)
    await expect(fs.deleteDoc(entry)).rejects.toMatchObject(denied)
    await expect(fs.setDoc(draft, { kind: 'receipt' })).rejects.toMatchObject(denied)
    const orphan = fs.doc(DB, 'entries', 'cancel-none')
    await expect(fs.setDoc(orphan, { kind: 'cancel' })).rejects.toMatchObject(denied)
    expect((await fs.getDoc(entry)).data()).toMatchObject({ kind: 'receipt' })
  })

  it('refuses a batch whole', async () => {
    const fs = await open()
    const batch = fs.writeBatch(DB)
    batch.set(fs.doc(DB, 'kits', 'k'), { id: 'k' })
    batch.update(fs.doc(DB, 'items', 'NOT-01'), { active: false })
    await expect(batch.commit()).rejects.toMatchObject({ code: 'not-found' })
    expect((await fs.getDoc(fs.doc(DB, 'kits', 'k'))).exists()).toBe(false)
  })

  it('keeps the photos of a cancelled receipt, and closes a missing piece once', async () => {
    const fs = await open()
    const page = fs.doc(DB, 'invoicePages', 'p')
    await fs.setDoc(page, { id: 'p', receiptId: 'training-r1' })
    await expect(fs.setDoc(page, { id: 'p' })).rejects.toThrow()
    await fs.setDoc(fs.doc(DB, 'entries', 'cancel-training-r1'), { kind: 'cancel' })
    await expect(fs.deleteDoc(page)).rejects.toThrow()
    const closing = fs.doc(DB, 'settlements', 's')
    await fs.setDoc(closing, { qty: 1 })
    await expect(fs.setDoc(closing, { qty: 2 })).rejects.toThrow()
    await fs.deleteDoc(closing)
    await expect(fs.deleteDoc(fs.doc(DB, 'items', 'TRN-01'))).rejects.toThrow()
  })

  it('writes the photo of a signed paper once', async () => {
    const fs = await open()
    const page = fs.doc(DB, 'signedPages', 'p')
    await fs.setDoc(page, { id: 'p', docId: 'training-r1' })
    await expect(fs.setDoc(page, { id: 'p', docId: 'other' })).rejects.toThrow()
    await fs.deleteDoc(page)
    expect((await fs.getDoc(page)).exists()).toBe(false)
  })

  it('merges, unions and updates by path, as Firestore does', async () => {
    const fs = await open()
    const ref = fs.doc(DB, 'drafts', 'c')
    await fs.setDoc(ref, { lines: { a: { x: 1 } }, ids: ['1'], at: new Date(5) })
    await fs.setDoc(ref, { lines: { b: { y: 2 } }, ids: fs.arrayUnion('1', '2') }, { merge: true })
    await fs.updateDoc(ref, new fs.FieldPath('lines', 'b', 'TRN-01'), { q: 3 }, 'lines.a.x', 9)
    const data = (await fs.getDoc(ref)).data()
    expect(data?.lines).toEqual({ a: { x: 9 }, b: { y: 2, 'TRN-01': { q: 3 } } })
    expect(data?.ids).toEqual(['1', '2'])
    expect((data?.at as Timestamp).toMillis()).toBe(5)
  })

  it('writes what a transaction decided, and finds by a field', async () => {
    const fs = await open()
    await fs.runTransaction(DB, async (tx) => {
      const snap = await tx.get(fs.doc(DB, 'items', 'TRN-01'))
      tx.update(snap.ref, { location: 'رف 9' })
      tx.set(fs.doc(DB, 'kits', 'k'), { id: 'k' })
    })
    const at = fs.query(fs.collection(DB, 'items'), fs.where('location', '==', 'رف 9'))
    expect((await fs.getDocs(at)).docs.map((d) => d.id)).toEqual(['TRN-01'])
    expect(() => fs.where('page', '>', 1)).toThrow()
  })
})

describe('listeners', () => {
  it('hear the store, then each change before the writer does', async () => {
    const fs = await open()
    const seen: string[] = []
    const kits = fs.onSnapshot(fs.collection(DB, 'kits'), {}, (s) =>
      seen.push(`kits ${(s as { size: number }).size}`),
    )
    const one = fs.onSnapshot(fs.doc(DB, 'settings', 'app'), {}, () => seen.push('settings'))
    await Promise.resolve()
    expect(seen).toEqual(['kits 0', 'settings'])
    await fs.setDoc(fs.doc(DB, 'kits', 'k'), { id: 'k' })
    expect(seen).toEqual(['kits 0', 'settings', 'kits 1'])
    kits()
    one()
    await fs.deleteDoc(fs.doc(DB, 'kits', 'k'))
    expect(seen).toHaveLength(3)
  })
})
