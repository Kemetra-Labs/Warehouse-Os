import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSyncStore,
  deriveSyncState,
  syncLabel,
  watchDelete,
  watchEarlierWrites,
  watchWrite,
} from '../../../src/data/sync'

describe('deriveSyncState', () => {
  it('is synced with nothing pending or failed', () => {
    expect(deriveSyncState(0, 0)).toEqual({ kind: 'synced', count: 0 })
  })
  it('is pending with N when writes wait', () => {
    expect(deriveSyncState(3, 0)).toEqual({ kind: 'pending', count: 3 })
  })
  it('failed wins over pending', () => {
    expect(deriveSyncState(3, 2)).toEqual({ kind: 'failed', count: 2 })
  })
})

describe('documents that could not be read', () => {
  it('are not called a failed send, win over waiting writes, and give way to a refusal', () => {
    expect(deriveSyncState(3, 0, 0, 2)).toEqual({ kind: 'unreadable', count: 2 })
    expect(deriveSyncState(0, 1, 0, 2)).toEqual({ kind: 'failed', count: 1 })
    const s = createSyncStore()
    s.reportInvalid(1)
    expect(s.getState().kind).toBe('unreadable')
  })
})

describe('syncLabel', () => {
  it('uses the Arabic labels', () => {
    expect(syncLabel({ kind: 'synced', count: 0 })).toBe('متزامن')
    expect(syncLabel({ kind: 'pending', count: 3 })).toBe('3 مستنية النت')
    expect(syncLabel({ kind: 'failed', count: 1 })).toBe('فشل الإرسال')
    expect(syncLabel({ kind: 'unreadable', count: 1 })).toBe('محتاج مراجعة')
  })
})

describe('createSyncStore', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sums pending counts across sources immediately', () => {
    const s = createSyncStore({ debounceMs: 400 })
    s.reportPending('items', 1)
    s.reportPending('movements', 2)
    expect(s.getState()).toEqual({ kind: 'pending', count: 3 })
  })

  it('debounces the flip back to synced', () => {
    const s = createSyncStore({ debounceMs: 400 })
    s.reportPending('movements', 2)
    s.reportPending('movements', 0)
    expect(s.getState().kind).toBe('pending')
    vi.advanceTimersByTime(399)
    expect(s.getState().kind).toBe('pending')
    vi.advanceTimersByTime(2)
    expect(s.getState().kind).toBe('synced')
  })

  it('cancels the synced flip when a write arrives meanwhile', () => {
    const s = createSyncStore({ debounceMs: 400 })
    s.reportPending('movements', 1)
    s.reportPending('movements', 0)
    vi.advanceTimersByTime(200)
    s.reportPending('movements', 1)
    vi.advanceTimersByTime(1000)
    expect(s.getState()).toEqual({ kind: 'pending', count: 1 })
  })

  it('shows failed immediately and keeps a stable snapshot when nothing changed', () => {
    const s = createSyncStore({ debounceMs: 400 })
    s.reportFailed(1)
    const a = s.getState()
    expect(a).toEqual({ kind: 'failed', count: 1 })
    s.reportFailed(1)
    expect(s.getState()).toBe(a)
  })

  it('notifies subscribers on change only and supports unsubscribe', () => {
    const s = createSyncStore({ debounceMs: 0 })
    const fn = vi.fn()
    const off = s.subscribe(fn)
    s.reportPending('a', 1)
    s.reportPending('a', 1)
    expect(fn).toHaveBeenCalledTimes(1)
    off()
    s.reportPending('a', 2)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('refused writes outside the outbox', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('turn the pill to failed until dismissed, whatever else is synced', () => {
    const s = createSyncStore({ debounceMs: 0 })
    expect(deriveSyncState(0, 0, 2)).toEqual({ kind: 'failed', count: 2 })
    s.reportRejected()
    expect(s.getState()).toEqual({ kind: 'failed', count: 1 })
    s.reportPending('items', 0)
    expect(s.getState().kind).toBe('failed')
    expect(s.rejectedCount()).toBe(1)
    s.clearRejected()
    vi.runAllTimers()
    expect(s.rejectedCount()).toBe(0)
    expect(s.getState().kind).toBe('synced')
  })

  it('watchWrite reports a rejected write, passes a good one through, and keeps the rejection', async () => {
    const s = createSyncStore({ debounceMs: 0 })
    await expect(watchWrite(Promise.resolve(7), s)).resolves.toBe(7)
    expect(s.rejectedCount()).toBe(0)
    await expect(watchWrite(Promise.reject(new Error('denied')), s)).rejects.toThrow('denied')
    expect(s.rejectedCount()).toBe(1)
  })
})

describe('refused writes after the app was closed', () => {
  beforeEach(() => localStorage.clear())

  it('are still told, until they are dismissed', () => {
    const s = createSyncStore({ storage: localStorage })
    s.reportRejected()
    s.reportRejected()
    const reopened = createSyncStore({ storage: localStorage })
    expect(reopened.getState()).toEqual({ kind: 'failed', count: 2 })
    reopened.clearRejected()
    expect(createSyncStore({ storage: localStorage }).getState().kind).toBe('synced')
  })

  it('dismissed in one tab, they are dismissed in the other', () => {
    const s = createSyncStore({ storage: localStorage })
    s.reportRejected()
    localStorage.removeItem('warehouse.refusedWrites.v1')
    window.dispatchEvent(new StorageEvent('storage', { key: 'warehouse.refusedWrites.v1' }))
    expect(s.rejectedCount()).toBe(0)
  })

  it('a damaged or blocked storage is not a refusal', () => {
    localStorage.setItem('warehouse.refusedWrites.v1', 'x')
    expect(createSyncStore({ storage: localStorage }).rejectedCount()).toBe(0)
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    } as unknown as Storage
    const s = createSyncStore({ storage: blocked })
    s.reportRejected()
    expect(s.rejectedCount()).toBe(1)
  })
})

describe('deletes the server has not answered', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('count as waiting, beside the edits, until the answer', async () => {
    const s = createSyncStore({ debounceMs: 0 })
    let done = (): void => undefined
    const write = watchDelete(new Promise<void>((resolve) => (done = resolve)), s)
    expect(s.getState()).toEqual({ kind: 'pending', count: 1 })
    s.reportPending('items', 1)
    expect(s.getState().count).toBe(2)
    s.reportPending('items', 0)
    done()
    await write
    await vi.runAllTimersAsync()
    expect(s.getState().kind).toBe('synced')
  })

  it('a refused one stops waiting and is told as refused', async () => {
    const s = createSyncStore({ debounceMs: 0 })
    await expect(watchDelete(Promise.reject(new Error('denied')), s)).rejects.toThrow('denied')
    expect(s.getState()).toEqual({ kind: 'failed', count: 1 })
    s.clearRejected()
    await vi.runAllTimersAsync()
    expect(s.getState().kind).toBe('synced')
  })

  it('of an earlier session show as waiting, but not in passing', async () => {
    const quick = createSyncStore({ debounceMs: 0 })
    watchEarlierWrites(() => Promise.resolve(), quick)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(quick.getState().kind).toBe('synced')

    const s = createSyncStore({ debounceMs: 0 })
    let done = (): void => undefined
    watchEarlierWrites(() => new Promise<void>((resolve) => (done = resolve)), s)
    expect(s.getState().kind).toBe('synced')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(s.getState()).toEqual({ kind: 'pending', count: 1 })
    s.reportPending('items', 3)
    expect(s.getState().count).toBe(3) // The three may be all there is.
    s.reportPending('items', 0)
    done()
    await vi.runAllTimersAsync()
    expect(s.getState().kind).toBe('synced')
  })

  it('of an earlier session are asked about again: a second tab is not told, a read can fail', async () => {
    const s = createSyncStore({ debounceMs: 0 })
    const answers = [
      () => Promise.reject(new Error('IndexedDB')),
      () => new Promise<void>(() => undefined),
      () => Promise.resolve(),
    ]
    const ask = vi.fn(() => answers.shift()?.() ?? Promise.resolve())
    watchEarlierWrites(ask, s)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.getState().kind).toBe('pending')
    await vi.advanceTimersByTimeAsync(11_000)
    expect(s.getState().kind).toBe('synced')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('a stopped watch changes nothing after another one started', async () => {
    const s = createSyncStore({ debounceMs: 0 })
    let late = (): void => undefined
    watchEarlierWrites(() => new Promise<void>((resolve) => (late = resolve)), s)()
    const stop = watchEarlierWrites(() => new Promise<void>(() => undefined), s)
    await vi.advanceTimersByTimeAsync(2_000)
    late()
    await vi.advanceTimersByTimeAsync(10)
    expect(s.getState().kind).toBe('pending')
    stop()
    await vi.advanceTimersByTimeAsync(10)
    expect(s.getState().kind).toBe('synced')
  })
})
