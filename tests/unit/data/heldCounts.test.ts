import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHeldCounts } from '../../../src/data/heldCounts'
import { newCountDraft, setCount } from '../../../src/domain/count'

const TODAY = '2026-12-22'
const moment = (nowMs: number) => ({ bookQty: 5, priceMinor: 100, nowMs })
const one = setCount(newCountDraft('', TODAY), 'A', 4, moment(1))
const two = setCount(one, 'B', 2, moment(2))

describe('counts held on this device', () => {
  beforeEach(() => localStorage.clear())

  it('survive the app closing, and go when the server has them', () => {
    createHeldCounts(localStorage).hold('k', two)
    const store = createHeldCounts(localStorage)
    expect(store.getState()['k']?.lines).toHaveLength(2)
    store.release('k', one.lines)
    expect(store.getState()['k']?.lines.map((l) => l.itemCode)).toEqual(['B'])
    store.release('k', two.lines)
    expect(createHeldCounts(localStorage).getState()).toEqual({})
  })

  it('an item counted again since the write stays held', () => {
    const store = createHeldCounts(localStorage)
    store.hold('k', one)
    store.hold('k', setCount(one, 'A', 9, moment(3)))
    store.release('k', one.lines)
    expect(store.getState()['k']?.lines[0]?.countedQty).toBe(9)
    store.discard('k')
    expect(store.getState()).toEqual({})
  })

  it('tells its listeners, and works without storage', () => {
    const store = createHeldCounts(null)
    const heard = vi.fn()
    const off = store.subscribe(heard)
    store.hold('k', one)
    off()
    store.discard('k')
    store.release('gone', one.lines)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('reads damaged storage as empty', () => {
    localStorage.setItem('warehouse.heldCounts.v1', '{"k":1}')
    expect(createHeldCounts(localStorage).getState()).toEqual({})
    localStorage.setItem('warehouse.heldCounts.v1', '{')
    expect(createHeldCounts(localStorage).getState()).toEqual({})
  })
})
