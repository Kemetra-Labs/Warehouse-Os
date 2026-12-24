import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createOutbox, type Outbox } from '../../../src/data/outbox'
import {
  ENTRY_KIND,
  EntryConflictError,
  queueEntry,
  reattachPending,
  retryEntry,
  wasUnanswered,
  type EntryPayload,
  type PostDeps,
} from '../../../src/data/post'
import type { NewEntry } from '../../../src/domain/types'

let outbox: Outbox

beforeEach(() => {
  outbox = createOutbox({ factory: new IDBFactory(), dbName: 'test-post', now: () => 1000 })
})

const entry: NewEntry = {
  kind: 'manual',
  businessDate: '2026-10-12',
  createdBy: 'owner',
  deviceId: 'dev',
  movements: [],
  receipt: null,
  issue: null,
  target: null,
  reason: null,
}
const payload: EntryPayload = { id: 'm1', entry, label: 'مرتجع', gtinLinks: [] }

const offline = () => Object.assign(new Error('offline'), { code: 'unavailable' })
const denied = () => Object.assign(new Error('denied'), { code: 'permission-denied' })

function deps(over: Partial<PostDeps> = {}): PostDeps {
  return {
    outbox,
    commit: vi.fn(() => Promise.resolve()),
    check: vi.fn(() => Promise.resolve(false)),
    ...over,
  }
}

const statuses = async () => (await outbox.list()).map((r) => [r.id, r.status])

describe('queueEntry', () => {
  it('holds the entry in the outbox before it is sent, then clears it on ack', async () => {
    let release!: () => void
    const commit = vi.fn(() => new Promise<void>((r) => (release = r)))
    const { committed } = await queueEntry(payload, deps({ commit }))
    expect(await outbox.list()).toEqual([
      expect.objectContaining({ id: 'm1', kind: ENTRY_KIND, status: 'pending' }),
    ])
    release()
    expect(await committed).toBe('acked')
    expect(await outbox.list()).toEqual([])
  })

  it('returns at once while the server is unreachable: it never waits for it', async () => {
    const commit = vi.fn(() => new Promise<void>(() => undefined))
    const queued = await Promise.race([
      queueEntry(payload, deps({ commit })).then(() => 'queued'),
      new Promise((r) => setTimeout(() => r('blocked'), 50)),
    ])
    expect(queued).toBe('queued')
  })

  it('a refused create that the server already holds is cleared (an earlier send landed)', async () => {
    const { committed } = await queueEntry(
      payload,
      deps({ commit: () => Promise.reject(denied()), check: () => Promise.resolve(true) }),
    )
    expect(await committed).toBe('cleared')
    expect(await outbox.list()).toEqual([])
  })

  it('a truly refused create stays in the outbox as failed, with the reason', async () => {
    const { committed } = await queueEntry(
      payload,
      deps({ commit: () => Promise.reject(denied()) }),
    )
    expect(await committed).toBe('failed')
    expect(await outbox.list()).toEqual([
      expect.objectContaining({ status: 'failed', error: expect.stringContaining('permission') }),
    ])
  })

  it('fails, never clears, when the server holds the id with other content', async () => {
    const { committed } = await queueEntry(
      payload,
      deps({
        commit: () => Promise.reject(denied()),
        check: () => Promise.reject(new EntryConflictError()),
      }),
    )
    expect(await committed).toBe('failed')
    expect((await outbox.list())[0]?.error).toContain('جهاز تاني')
  })

  it('stays pending when the network goes before the server says what it holds', async () => {
    const { committed } = await queueEntry(
      payload,
      deps({
        commit: () => Promise.reject(denied()),
        check: () => Promise.reject(offline()),
      }),
    )
    expect(await committed).toBe('pending')
    const [row] = await outbox.list()
    expect(row?.status).toBe('pending')
    expect(wasUnanswered(row?.error ?? null)).toBe(true)
    // Asked again, the server has it after all.
    await reattachPending({ ...deps({ check: () => Promise.resolve(true) }), outbox })
    expect(await outbox.list()).toEqual([])
  })
})

describe('reattachPending', () => {
  it('clears what the server holds, sends again what it does not, and waits while offline', async () => {
    await outbox.put({ id: 'held', kind: ENTRY_KIND, payload: { ...payload, id: 'held' } })
    await outbox.put({ id: 'lost', kind: ENTRY_KIND, payload: { ...payload, id: 'lost' } })
    await outbox.put({ id: 'far', kind: ENTRY_KIND, payload: { ...payload, id: 'far' } })
    const commit = vi.fn(() => Promise.resolve())
    const check = vi.fn((p: EntryPayload) =>
      p.id === 'held'
        ? Promise.resolve(true)
        : p.id === 'far'
          ? Promise.reject(offline())
          : Promise.resolve(false),
    )
    const results = await reattachPending({ ...deps({ commit, check }), outbox })
    // Same createdAt: the outbox lists them by id (far, held, lost).
    expect(results).toEqual(['pending', 'cleared', 'cleared'])
    expect(commit).toHaveBeenCalledTimes(1)
    expect(await statuses()).toEqual([['far', 'pending']])
  })

  it('fails an unreadable payload instead of keeping it forever', async () => {
    await outbox.put({ id: 'old', kind: 'receipt-post', payload: { draft: {} } })
    expect(await reattachPending({ ...deps(), outbox })).toEqual(['failed'])
    expect(await statuses()).toEqual([['old', 'failed']])
  })

  it('leaves failed entries alone (a person decides)', async () => {
    await outbox.put({ id: 'm1', kind: ENTRY_KIND, payload })
    await outbox.markFailed('m1', 'denied')
    const commit = vi.fn(() => Promise.resolve())
    expect(await reattachPending({ ...deps({ commit }), outbox })).toEqual([])
    expect(commit).not.toHaveBeenCalled()
  })
})

describe('an answer that comes late', () => {
  it('neither revives a dropped entry nor touches the one that took its place', async () => {
    const first = await outbox.put({ id: 'm1', kind: ENTRY_KIND, payload })
    await outbox.markFailed('m1', 'denied', first)
    await outbox.markDropped(['m1'])
    await outbox.markUnanswered('m1', 'unavailable: x', first)
    expect(await statuses()).toEqual([['m1', 'dropped']])
    await outbox.put({ id: 'm1', kind: ENTRY_KIND, payload })
    await outbox.markFailed('m1', 'denied', first)
    await outbox.markAcked('m1', first)
    expect(await statuses()).toEqual([['m1', 'pending']])
  })

  it('an entry closed while the server was asked about it is not sent', async () => {
    await outbox.put({ id: 'm1', kind: ENTRY_KIND, payload })
    const commit = vi.fn(() => Promise.resolve())
    const check = async () => {
      await outbox.markFailed('m1', 'denied')
      await outbox.markDropped(['m1'])
      return false
    }
    await reattachPending({ ...deps({ commit, check }), outbox })
    expect(commit).not.toHaveBeenCalled()
  })

  it('a second tap on retry sends nothing', async () => {
    await outbox.put({ id: 'm1', kind: ENTRY_KIND, payload })
    await outbox.markFailed('m1', 'denied')
    const row = (await outbox.list())[0]!
    const commit = vi.fn(() => new Promise<void>(() => undefined))
    await retryEntry(row, { ...deps({ commit }), outbox })
    await retryEntry(row, { ...deps({ commit }), outbox })
    expect(commit).toHaveBeenCalledTimes(1)
  })
})

describe('retryEntry', () => {
  it('sends a failed entry again and clears it on ack', async () => {
    await outbox.put({ id: 'm1', kind: ENTRY_KIND, payload })
    await outbox.markFailed('m1', 'denied')
    const row = (await outbox.list())[0]!
    const result = await retryEntry(row, { ...deps(), outbox })
    expect(result.ok).toBe(true)
    if (result.ok) expect(await result.outcome).toBe('acked')
    expect(await outbox.list()).toEqual([])
  })

  it('refuses an unreadable payload without touching the outbox', async () => {
    const result = await retryEntry(
      { id: 'x', kind: 'other', payload: null, status: 'failed', error: 'e', createdAt: 1 },
      { ...deps(), outbox },
    )
    expect(result).toEqual({ ok: false })
  })
})
