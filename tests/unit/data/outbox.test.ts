import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createOutbox, type Outbox } from '../../../src/data/outbox'

let factory: IDBFactory
let outbox: Outbox

const entry = { id: 'issue-14', kind: 'issue.post', payload: { lines: 3 } }

beforeEach(() => {
  factory = new IDBFactory()
  outbox = createOutbox({ factory, dbName: 'test-outbox', now: () => 1000 })
})

describe('outbox', () => {
  it('stores an entry before commit as pending', async () => {
    await outbox.put(entry)
    const rows = await outbox.list()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: 'issue-14',
      status: 'pending',
      error: null,
      createdAt: 1000,
    })
  })

  it('holds several entries at once, or none of them', async () => {
    const second = { ...entry, id: 'issue-15' }
    const broken = { ...entry, id: 'issue-16', payload: { run: () => 1 } }
    await expect(outbox.putAll([second, broken])).rejects.toThrow()
    expect(await outbox.list()).toEqual([])
    await outbox.putAll([entry, second])
    expect((await outbox.list()).map((r) => [r.id, r.status])).toEqual([
      ['issue-14', 'pending'],
      ['issue-15', 'pending'],
    ])
  })

  it('deletes the entry on ack', async () => {
    await outbox.put(entry)
    await outbox.markAcked('issue-14')
    expect(await outbox.list()).toEqual([])
  })

  it('marks the entry failed on reject and keeps the payload', async () => {
    await outbox.put(entry)
    await outbox.markFailed('issue-14', 'permission-denied')
    const [row] = await outbox.list()
    expect(row).toMatchObject({
      status: 'failed',
      error: 'permission-denied',
      payload: { lines: 3 },
    })
  })

  it('a failed entry can be marked reviewed: the payload and the error stay', async () => {
    await outbox.put(entry)
    await outbox.markReviewed('issue-14')
    expect((await outbox.list())[0]?.status).toBe('pending')
    await outbox.markFailed('issue-14', 'conflict')
    await outbox.markReviewed('issue-14')
    expect((await outbox.list())[0]).toMatchObject({
      status: 'reviewed',
      error: 'conflict',
      payload: { lines: 3 },
    })
  })

  it('ignores markFailed for an unknown id', async () => {
    await outbox.markFailed('nope', 'x')
    expect(await outbox.list()).toEqual([])
  })

  it('survives a reload (new connection)', async () => {
    await outbox.put(entry)
    await outbox.markFailed('issue-14', 'boom')
    outbox.close()
    const reopened = createOutbox({ factory, dbName: 'test-outbox' })
    const [row] = await reopened.list()
    expect(row).toMatchObject({ id: 'issue-14', status: 'failed', error: 'boom' })
    reopened.close()
  })

  it('lists entries oldest first', async () => {
    let t = 0
    const o = createOutbox({ factory, dbName: 'order', now: () => ++t })
    await o.put({ ...entry, id: 'b' })
    await o.put({ ...entry, id: 'a' })
    expect((await o.list()).map((e) => e.id)).toEqual(['b', 'a'])
    o.close()
  })

  it('keeps an unanswered entry pending, with the reason', async () => {
    await outbox.put(entry)
    await outbox.markUnanswered('issue-14', 'unavailable: gone')
    expect(await outbox.list()).toEqual([
      expect.objectContaining({ status: 'pending', error: 'unavailable: gone' }),
    ])
  })

  it('drops refused entries together, keeps what they hold, and restores one', async () => {
    await outbox.put(entry)
    await outbox.put({ ...entry, id: 'issue-15' })
    await outbox.put({ ...entry, id: 'issue-16' })
    await outbox.markFailed('issue-14', 'denied')
    await outbox.markFailed('issue-15', 'denied')
    await outbox.markDropped(['issue-14', 'issue-15', 'issue-16'])
    const statuses = async () => (await outbox.list()).map((e) => e.status)
    expect(await statuses()).toEqual(['dropped', 'dropped', 'pending'])
    expect((await outbox.list())[0]).toMatchObject({ payload: entry.payload, error: 'denied' })
    await outbox.restore('issue-14')
    await outbox.restore('issue-16')
    expect(await statuses()).toEqual(['failed', 'dropped', 'pending'])
  })

  it('notifies subscribers after changes', async () => {
    const fn = vi.fn()
    const off = outbox.subscribe(fn)
    await outbox.put(entry)
    await outbox.markAcked('issue-14')
    expect(fn).toHaveBeenCalledTimes(2)
    off()
    await outbox.put(entry)
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
