import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHeldCounts } from '../../../src/data/heldCounts'
import { newCountDraft, setCount } from '../../../src/domain/count'

const TODAY = '2026-12-22'
const moment = (nowMs: number) => ({ bookQty: 5, bookMoves: 1, bookSum: 1, priceMinor: 100, nowMs })
const one = setCount(newCountDraft('', TODAY), 'A', 4, moment(1))
const two = setCount(one, 'B', 2, moment(2))

describe('counts held on this device', () => {
  beforeEach(() => localStorage.clear())

  it('survive the app closing, and follow what another device counted later', () => {
    createHeldCounts(localStorage, () => 1).hold('k', two)
    const store = createHeldCounts(localStorage, () => 1)
    store.hold('k', setCount(one, 'A', 9, moment(3)))
    store.follow('k', [...one.lines, ...setCount(two, 'B', null, moment(4)).lines.slice(1)])
    const held = createHeldCounts(localStorage, () => 1).getState()['k']
    expect(held?.lines.map((l) => [l.itemCode, l.countedQty])).toEqual([
      ['A', 9],
      ['B', null],
    ])
    store.discard('k')
    expect(createHeldCounts(localStorage, () => 1).getState()).toEqual({})
  })

  it('are let go when nobody touched them for months', () => {
    createHeldCounts(localStorage).hold('k', two)
    expect(createHeldCounts(localStorage, () => 90 * 86_400_000).getState()).toEqual({})
  })

  it('two open tabs do not overwrite each other', () => {
    const a = createHeldCounts(localStorage, () => 1)
    const b = createHeldCounts(localStorage, () => 1)
    a.hold('k', one)
    b.hold('j', two)
    expect(Object.keys(b.getState()).sort()).toEqual(['j', 'k'])
    window.dispatchEvent(new StorageEvent('storage', { key: 'warehouse.heldCounts.v1' }))
    expect(Object.keys(a.getState()).sort()).toEqual(['j', 'k'])
  })

  it('tells its listeners, and works without storage', () => {
    const store = createHeldCounts(null)
    const heard = vi.fn()
    const off = store.subscribe(heard)
    store.hold('k', one)
    off()
    store.discard('k')
    store.follow('gone', one.lines)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('reads damaged storage as empty', () => {
    localStorage.setItem('warehouse.heldCounts.v1', '{"k":1}')
    expect(createHeldCounts(localStorage).getState()).toEqual({})
    localStorage.setItem('warehouse.heldCounts.v1', '{')
    expect(createHeldCounts(localStorage).getState()).toEqual({})
  })
})
