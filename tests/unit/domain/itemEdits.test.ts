import { describe, expect, it } from 'vitest'
import {
  afterSend,
  changeOf,
  decide,
  isUnsent,
  markTried,
  mergeHeld,
  newItem,
  needsChoice,
  resolveField,
  withHeld,
  followItems,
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
  return newItem(stored, 5)
}

describe('decide', () => {
  it('writes a field the server still holds as it was', () => {
    const d = decide(change({ priceMinor: 120 }), base)
    expect(d).toEqual({
      write: { priceMinor: 120 },
      create: false,
      left: null,
      gone: false,
      priced: { at: 5, over: null },
    })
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

  it('knows its own new item, landed with no answer and renamed since', () => {
    const sent = markTried(made()) as HeldNew
    const renamed = mergeHeld(sent, changeOf(sent.item, { nameAr: 'اسم أدق' }, 6)) as HeldNew
    expect(decide(renamed, sent.item)).toMatchObject({ write: { nameAr: 'اسم أدق' }, left: null })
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
  it('does not take a sent edit of this device for one of another', () => {
    const second = change({ priceMinor: 130 }, { ...base, priceMinor: 120 })
    const held = mergeHeld(markTried(change({ priceMinor: 120 })), second)
    for (const priceMinor of [100, 120]) {
      expect(held && decide(held, { ...base, priceMinor }).write).toEqual({ priceMinor: 130 })
    }
  })

  it('asks when another device set what was typed here and never sent', () => {
    const second = change({ size: '14' }, { ...base, size: '12' })
    const held = mergeHeld(change({ size: '12' }), second)
    expect(held && decide(held, { ...base, size: '12' }).write).toBeNull()
  })

  it('has nothing to send for a change that was taken back', () => {
    const back = change({ active: true }, { ...base, active: false })
    expect(mergeHeld(change({ active: false }), back)).toBeNull()
  })

  it('keeps when the price was typed, whatever is edited after it', () => {
    const priced = changeOf(base, { priceMinor: 120 }, 5, 'r-1')
    const held = mergeHeld(priced, changeOf(base, { size: '12' }, 9))
    expect(held && decide(held, base).priced).toEqual({ at: 5, over: 'r-1' })
    const own = mergeHeld(made(), changeOf(made().item, { priceMinor: 120 }, 9, 'r-2'))
    expect(own && decide(own, null)).toMatchObject({ create: true, priced: { at: 9, over: 'r-2' } })
    expect(withHeld([], { 'SCR-09': own as HeldNew })[0]?.priceSetAt).toEqual(new Date(9))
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
    const mine = resolveField(clash, 'priceMinor', 'mine', 130, 9) as HeldChange
    expect(decide(mine, server).write).toEqual({ priceMinor: 120 })
    expect(decide(mine, { ...server, priceMinor: 140 }).write).toBeNull()
  })

  it('ends with theirs, or when the server comes to hold mine', () => {
    expect(resolveField(clash, 'priceMinor', 'theirs', 130, 9)).toBeNull()
    expect(followItems({ 'SCR-01': clash }, [{ ...server, priceMinor: 120 }])).toEqual({})
    const held = { 'SCR-01': clash }
    expect(followItems(held, [server])).toBe(held)
  })
})

describe('a new item under a code that shows another item', () => {
  it('steps aside at once, and stays when the item is its own', () => {
    const other = item('SCR-09', { nameAr: 'شريحة' })
    const held = { 'SCR-09': made() }
    expect(followItems(held, [other])).toEqual({ 'taken:SCR-09': { ...made(), taken: true } })
    expect(followItems(held, [{ ...other, nameAr: made().item.nameAr }])).toBe(held)
  })

  it('knows what it sent, however often it was tried again', () => {
    let h: HeldNew = markTried(made()) as HeldNew
    h = mergeHeld(h, changeOf(h.item, { nameAr: 'اسم أدق' }, 6)) as HeldNew
    for (let i = 0; i < 9; i += 1) h = markTried(h) as HeldNew
    expect(h.tried).toHaveLength(2)
    expect(decide(h, made().item).write).toEqual({ nameAr: 'اسم أدق' })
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
