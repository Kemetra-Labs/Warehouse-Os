import { expect, it, vi } from 'vitest'
import { createLiveStore } from '../../../src/data/live'

it('is live only while every collection is heard, and tells of a change once', () => {
  const live = createLiveStore()
  const changed = vi.fn()
  const off = live.subscribe(changed)
  live.report('items', true)
  expect(live.getState()).toBe(true)
  live.report('items', false)
  live.report('entries', false)
  live.report('items', true)
  expect(live.getState()).toBe(false)
  live.report('entries', true)
  live.report('entries', true)
  expect(live.getState()).toBe(true)
  expect(changed).toHaveBeenCalledTimes(4)
  off()
})
