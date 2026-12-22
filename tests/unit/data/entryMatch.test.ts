import { describe, expect, it } from 'vitest'
import { sameEntry } from '../../../src/data/entryMatch'
import { cancelEntry, receiptEntry } from '../../../src/domain/entry'
import { toPostBatch } from '../../../src/domain/receipt'
import type { NewEntry } from '../../../src/domain/types'
import { draftWith, goodLine, ITEM_A, ITEMS } from '../../helpers/receiptFixtures'

const post = (qty: number, deviceId = 'phone', supplier = 'المركز الدولي'): NewEntry => {
  const ctx = { uid: 'owner', deviceId }
  const draft = draftWith([goodLine(1, ITEM_A, { invoicedQty: qty, countedQty: qty })], {
    supplier,
  })
  return receiptEntry(draft, toPostBatch(draft, { id: 'r1', items: ITEMS, ...ctx }), ctx)
}
/** As Firestore gives it back: other key order, and the server's own fields. */
const held = (e: NewEntry): Record<string, unknown> => ({
  postedAt: { seconds: 1 },
  ...Object.fromEntries(Object.entries(e).reverse()),
})

describe('sameEntry', () => {
  it('the same document is the same, whatever the key order or the device', () => {
    expect(sameEntry(held(post(4)), post(4))).toBe(true)
    expect(sameEntry(held(post(4, 'laptop')), post(4))).toBe(true)
  })

  it('the same draft posted with another quantity is a conflict, though its movement ids match', () => {
    const [laptop, phone] = [post(5, 'laptop'), post(4)]
    expect(laptop.movements.map((m) => m.id)).toEqual(phone.movements.map((m) => m.id))
    expect(sameEntry(held(laptop), phone)).toBe(false)
  })

  it('another header is a conflict too', () => {
    expect(sameEntry(held(post(4, 'phone', 'إيجي فيكس')), post(4))).toBe(false)
  })

  it('treats undefined as the null Firestore stores', () => {
    const { target: _t, ...rest } = post(4)
    const mine = { ...rest, target: undefined } as unknown as NewEntry
    expect(sameEntry(held(post(4)), mine)).toBe(true)
  })

  it('two cancels of one document are the same cancel, whatever the reason', () => {
    const ctx = { uid: 'owner', deviceId: 'phone' }
    const cancel = (reason: string) =>
      cancelEntry('r1', { reversals: [], reason }, '2026-10-12', ctx).entry
    expect(sameEntry(held(cancel('اتكرر')), cancel('غلط'))).toBe(true)
  })
})
