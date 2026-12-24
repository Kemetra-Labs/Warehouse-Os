import { describe, expect, it } from 'vitest'
import {
  afterSend,
  changeOf,
  decide,
  isUnsent,
  mergeHeld,
  needsChoice,
  resolveField,
  withHeld,
  withoutEnded,
  type HeldChange,
  type HeldNew,
} from '../../../src/domain/itemEdits'
import type { StoredItem } from '../../../src/domain/items'
import { item } from '../../helpers/receiptFixtures'

const G1 = '6221234567890'
const G2 = '6221234567891'
const G3 = '6221234567892'
const base = item('SCR-01', { priceMinor: 100, size: '10', gtins: [G1] })
const change = (patch: Partial<StoredItem>, on = base): HeldChange => changeOf(on, patch, 5)
const made = (over: Parameters<typeof item>[1] = {}): HeldNew => {
  const { updatedAt: _u, ...stored } = item('SCR-09', { nameAr: 'مسمار جديد', ...over })
  return { kind: 'new', at: 5, item: stored, taken: false }
}

describe('decide', () => {
  it('writes a field the server still holds as it was', () => {
    const d = decide(change({ priceMinor: 120 }), base)
    expect(d).toEqual({ write: { priceMinor: 120 }, create: false, left: null, gone: false })
  })

  it('writes the other fields, and holds the one another device changed', () => {
    const d = decide(change({ priceMinor: 120, size: '12' }), { ...base, priceMinor: 130 })
    expect(d.write).toEqual({ size: '12' })
    expect(d.left && needsChoice(d.left)).toBe(true)
    expect(d.left && isUnsent(d.left)).toBe(false)
  })

  it('has nothing to do when the server holds the same, as after a lost answer', () => {
    const d = decide(change({ priceMinor: 120 }), { ...base, priceMinor: 120 })
    expect(d).toMatchObject({ write: null, left: null })
  })

  it('writes a price set again to its stored value: it is stamped again', () => {
    expect(decide(change({ priceMinor: 100 }), base).write).toEqual({ priceMinor: 100 })
  })

  it('merges the barcodes of both devices', () => {
    const d = decide(change({ gtins: [G2] }), { ...base, gtins: [G1, G3] })
    expect(d).toMatchObject({ write: { gtins: [G3, G2] }, left: null })
  })

  it('takes no place and an emptied place for the same', () => {
    const d = decide(change({ location: 'رف 3' }), { ...base, location: '' })
    expect(d).toMatchObject({ write: { location: 'رف 3' }, left: null })
  })

  it('says when the item is gone', () => {
    expect(decide(change({ size: '12' }), null).gone).toBe(true)
  })

  it('creates a new item, and never over another one', () => {
    expect(decide(made(), null)).toMatchObject({ create: true, left: null })
    const other = item('SCR-09', { nameAr: 'شريحة' })
    expect(decide(made(), other)).toMatchObject({ write: null, left: { taken: true } })
  })

  it('compares the same item made on both devices field by field', () => {
    const mine = made({ priceMinor: 100, size: '12', supplier: '' })
    const theirs = { ...mine.item, priceMinor: 130, size: '', supplier: 'شركة' }
    const d = decide(mine, theirs)
    expect(d.write).toEqual({ size: '12' })
    expect(d.left).toMatchObject({ kind: 'change', fields: { priceMinor: { clash: true } } })
  })
})

describe('mergeHeld', () => {
  it('does not take an edit of this device for one of another', () => {
    const second = change({ priceMinor: 130 }, { ...base, priceMinor: 120 })
    const held = mergeHeld(change({ priceMinor: 120 }), second)
    for (const priceMinor of [100, 120]) {
      expect(held && decide(held, { ...base, priceMinor }).write).toEqual({ priceMinor: 130 })
    }
  })

  it('edits a new item in place, and takes back a barcode', () => {
    const held = mergeHeld(made(), change({ size: '14', gtins: [G1, G2] }))
    expect(held).toMatchObject({ kind: 'new', item: { size: '14', gtins: [G2] } })
    const on = { ...base, gtins: [G1, G2] }
    expect(mergeHeld(change({ gtins: [G1, G2] }), change({ gtins: [G1] }, on))).toMatchObject({
      addGtins: [],
      removeGtins: [G2],
    })
  })
})

describe('afterSend', () => {
  it('keeps what was typed while the edit was on its way', () => {
    const sent = change({ priceMinor: 120, size: '12' })
    const now = mergeHeld(sent, change({ priceMinor: 130 }, { ...base, priceMinor: 120 }))
    const after = afterSend(now, sent, null)
    expect(after).toMatchObject({ fields: { priceMinor: { to: 130 } } })
    expect(Object.keys((after as HeldChange).fields)).toEqual(['priceMinor'])
    expect(afterSend(sent, sent, null)).toBeNull()
  })

  it('turns an edit of a new item that has just landed into a change', () => {
    const sent = made()
    const now = mergeHeld(sent, changeOf(sent.item, { size: '14' }, 6))
    const after = afterSend(now, sent, null)
    expect(after).toMatchObject({ kind: 'change', fields: { size: { to: '14' } } })
    expect(Object.keys((after as HeldChange).fields)).toEqual(['size'])
    expect(afterSend(sent, sent, null)).toBeNull()
  })
})

describe('a clash', () => {
  const server = { ...base, priceMinor: 130 }
  const clash = decide(change({ priceMinor: 120 }), server).left as HeldChange

  it('shows the other value until one is picked', () => {
    expect(withHeld([server], { 'SCR-01': clash })[0]?.priceMinor).toBe(130)
  })

  it('sends mine over the value that was shown, and asks again about a newer one', () => {
    const mine = resolveField(clash, 'priceMinor', 'mine', 130) as HeldChange
    expect(decide(mine, server).write).toEqual({ priceMinor: 120 })
    expect(decide(mine, { ...server, priceMinor: 140 }).write).toBeNull()
  })

  it('ends with theirs, or when the server comes to hold mine', () => {
    expect(resolveField(clash, 'priceMinor', 'theirs', 130)).toBeNull()
    expect(withoutEnded({ 'SCR-01': clash }, [{ ...server, priceMinor: 120 }])).toEqual({})
    const held = { 'SCR-01': clash }
    expect(withoutEnded(held, [server])).toBe(held)
  })
})

describe('withHeld', () => {
  it('shows what waits: edits, a stamped price and new items', () => {
    const shown = withHeld([base], { 'SCR-01': change({ priceMinor: 120 }), 'SCR-09': made() })
    expect(shown.map((i) => [i.code, i.priceMinor])).toEqual([
      ['SCR-01', 120],
      ['SCR-09', made().item.priceMinor],
    ])
    expect(shown[0]?.priceSetAt).toEqual(new Date(5))
  })

  it('shows the other item under a code that was taken', () => {
    const other = item('SCR-09', { nameAr: 'شريحة' })
    expect(withHeld([other], { 'SCR-09': { ...made(), taken: true } })).toEqual([other])
  })
})
