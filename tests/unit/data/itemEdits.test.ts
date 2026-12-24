import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createItemEditSender,
  createItemEditStore,
  RefusedError,
  type Decide,
} from '../../../src/data/itemEdits'
import { createSyncStore } from '../../../src/data/sync'
import { changeOf } from '../../../src/domain/itemEdits'
import type { StoredItem } from '../../../src/domain/items'
import { item } from '../../helpers/receiptFixtures'

const base = item('SCR-01', { priceMinor: 100 })
const second = item('SCR-02', { priceMinor: 200 })

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

/** A server of items, with a network that can be cut and codes it refuses. */
function setup() {
  const server = new Map<string, StoredItem>([
    ['SCR-01', base],
    ['SCR-02', second],
  ])
  const net = { online: true, reachable: true, told: true }
  const refuses = new Set<string>()
  const store = createItemEditStore(localStorage)
  const sync = createSyncStore()
  const transact = vi.fn(async (codes: readonly string[], decide: Decide) => {
    if (!net.reachable) throw new Error('unavailable')
    const writes = codes.map((c) => [c, decide(c, server.get(c) ?? null)] as const)
    if (writes.some(([c, d]) => d.write && refuses.has(c))) throw new RefusedError()
    for (const [c, d] of writes) {
      if (d.write) server.set(c, { ...(server.get(c) as StoredItem), ...d.write })
    }
  })
  const sender = createItemEditSender({
    store,
    transact,
    sync,
    earlierWrites: () => (net.told ? Promise.resolve() : new Promise(() => undefined)),
    shown: () => Promise.resolve(),
    online: () => net.online,
  })
  const price = (code: string): number | undefined => server.get(code)?.priceMinor
  const edit = (on: typeof base, priceMinor: number) =>
    sender.hold(new Map([[on.code, changeOf(on, { priceMinor }, 1)]]))
  return { server, net, refuses, store, sync, transact, sender, price, edit }
}

describe('the item edit sender', () => {
  it('sends an edit and holds nothing after', async () => {
    const t = setup()
    await t.edit(base, 120)
    expect(t.price('SCR-01')).toBe(120)
    expect(t.store.getState()).toEqual({})
    expect(localStorage.length).toBe(0)
  })

  it('holds an offline edit over a restart, and sends it when the network is back', async () => {
    const t = setup()
    t.net.online = false
    void t.edit(base, 120)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.transact).not.toHaveBeenCalled()
    expect(createItemEditStore(localStorage).getState()).toEqual(t.store.getState())

    const target = new EventTarget()
    const stop = t.sender.start(target)
    t.net.online = true
    target.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)
    expect(t.price('SCR-01')).toBe(120)
    stop()
  })

  it('keeps an edit that clashes, and leaves the server as it is', async () => {
    const t = setup()
    t.server.set('SCR-01', { ...base, priceMinor: 130 })
    await t.edit(base, 120)
    expect(t.price('SCR-01')).toBe(130)
    expect(t.store.getState()).toMatchObject({
      'SCR-01': { fields: { priceMinor: { to: 120, clash: true } } },
    })
  })

  it('tries again while the server cannot be reached', async () => {
    const t = setup()
    t.net.reachable = false
    void t.edit(base, 120)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(t.price('SCR-01')).toBe(100)
    t.net.reachable = true
    await vi.advanceTimersByTimeAsync(5_000)
    expect(t.price('SCR-01')).toBe(120)
  })

  it('tells of a refused edit, without holding back the others', async () => {
    const t = setup()
    t.refuses.add('SCR-01')
    t.net.online = false
    const refused = expect(t.edit(base, 120)).rejects.toThrow(RefusedError)
    const taken = t.edit(second, 220)
    t.net.online = true
    t.sender.flush()
    await refused
    await taken
    expect(t.price('SCR-02')).toBe(220)
    expect(t.store.getState()).toEqual({})
    expect(t.sync.rejectedCount()).toBe(1)
  })

  it('asks again when it is not told that the earlier writes landed', async () => {
    const t = setup()
    t.net.told = false
    void t.edit(base, 120)
    await vi.advanceTimersByTimeAsync(5_000)
    t.net.told = true
    await vi.advanceTimersByTimeAsync(10_000)
    expect(t.price('SCR-01')).toBe(120)
  })

  it('keeps a new item whose code was taken apart from edits of the other item', async () => {
    const t = setup()
    const { updatedAt: _u, ...mine } = { ...base, nameAr: 'صنفي' }
    await t.sender.hold(new Map([['SCR-01', mine]]))
    expect(t.price('SCR-01')).toBe(100)
    await t.edit(base, 120)
    expect(t.price('SCR-01')).toBe(120)
    expect(t.store.getState()).toMatchObject({
      'taken:SCR-01': { item: { nameAr: 'صنفي', priceMinor: 100 }, taken: true },
    })
  })

  it('answers an edit that changes nothing while the item waits for a choice', async () => {
    const t = setup()
    t.server.set('SCR-01', { ...base, priceMinor: 130 })
    await t.edit(base, 120)
    await t.sender.hold(new Map([['SCR-01', changeOf(base, {}, 1)]]))
  })

  it('has nothing to wait for when nothing changed', async () => {
    const t = setup()
    await t.sender.hold(new Map([['SCR-01', changeOf(base, {}, 1)]]))
    expect(t.transact).not.toHaveBeenCalled()
  })
})
