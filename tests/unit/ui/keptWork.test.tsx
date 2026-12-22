import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScreenBoundary } from '../../../src/app/ScreenBoundary'
import { isAnswer } from '../../../src/data/DataProvider'
import { newLine } from '../../../src/domain/receipt'
import { permitsServedBefore, type IssuedPermits } from '../../../src/domain/issueEdit'
import { splitOpenLine } from '../../../src/domain/receiptEdit'
import { pillView } from '../../../src/ui/components/SyncPill'
import { draftWith, goodLine, ITEM_A, ITEM_B } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('an unfinished receiving line', () => {
  const done = goodLine(1, ITEM_A)
  const half = { ...newLine(2), itemCode: ITEM_B.code }

  it('comes back open, apart from the finished lines', () => {
    const { draft, open } = splitOpenLine(draftWith([done, half]))
    expect(draft.lines).toEqual([done])
    expect(open).toEqual(half)
  })

  it('leaves a receipt whose lines are all finished as it is', () => {
    const whole = draftWith([done])
    expect(splitOpenLine(whole)).toEqual({ draft: whole, open: null })
    expect(splitOpenLine(draftWith([])).open).toBeNull()
  })
})

describe('permitsServedBefore', () => {
  const batch = (over: Partial<IssuedPermits>): IssuedPermits => ({
    id: 'a',
    number: 4,
    status: 'posted',
    permits: ['111'],
    ...over,
  })

  it('names the posted batch that already served a permit', () => {
    expect(permitsServedBefore(['111', '222'], [batch({})], 'new')).toEqual([
      { permit: '111', batch: 4 },
    ])
  })

  it('does not count the batch itself, a draft or a cancelled one', () => {
    const others = [batch({}), batch({ id: 'b', status: 'draft' })]
    expect(permitsServedBefore(['111'], others, 'a')).toEqual([])
    expect(permitsServedBefore(['111'], [batch({ status: 'cancelled' })], 'new')).toEqual([])
  })
})

describe('before the server answers', () => {
  it('an empty cache is not an empty store', () => {
    expect(isAnswer([], true)).toBe(false)
    expect(isAnswer([], false)).toBe(true)
    expect(isAnswer([1], true)).toBe(true)
  })

  it('the sync pill never says synced while the data is loading', () => {
    const synced = { kind: 'synced', count: 0 } as const
    expect(pillView(synced, true, true).kind).toBe('checking')
    expect(pillView(synced, true, false).kind).toBe('synced')
    expect(pillView({ kind: 'failed', count: 1 }, true, true).kind).toBe('failed')
  })
})

describe('ScreenBoundary', () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
  })

  const Broken = (): ReactNode => {
    throw new Error('boom')
  }

  it('keeps a failing screen to itself, and clears on the next screen', () => {
    act(() =>
      root.render(
        <ScreenBoundary resetKey="/a">
          <Broken />
        </ScreenBoundary>,
      ),
    )
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('الشاشة دي ما فتحتش')
    act(() =>
      root.render(
        <ScreenBoundary resetKey="/b">
          <p>تمام</p>
        </ScreenBoundary>,
      ),
    )
    expect(host.textContent).toBe('تمام')
  })
})
