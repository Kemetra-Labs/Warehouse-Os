import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The mode is read when the page loads: a fresh import is a fresh page. */
const page = async () => {
  vi.resetModules()
  return import('../../../src/training/mode')
}
const load = vi.fn()

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  load.mockClear()
  vi.stubGlobal('indexedDB', { deleteDatabase: vi.fn() })
})

describe('training mode', () => {
  it('is off until it is started, and changes only with a new page', async () => {
    const real = await page()
    expect(real.currentMode()).toBe('real')
    expect(real.startTraining(load)).toBe(true)
    expect(load).toHaveBeenCalledOnce()
    expect(real.isTraining()).toBe(false)
    expect((await page()).isTraining()).toBe(true)
  })

  it('keeps nothing where the real store keeps its own', async () => {
    localStorage.setItem('warehouse.itemEdits', 'real')
    ;(await page()).startTraining(load)
    const training = await page()
    const held = training.deviceStorage()
    expect(held?.getItem('warehouse.itemEdits')).toBeNull()
    held?.setItem('warehouse.itemEdits', 'practice')
    expect(held?.getItem('warehouse.itemEdits')).toBe('practice')
    expect(localStorage.getItem('warehouse.itemEdits')).toBe('real')
    expect(training.outboxName()).toMatch(/^warehouse-outbox-training-.+/)

    training.leaveTraining(load)
    const real = await page()
    expect(real.currentMode()).toBe('real')
    expect(real.outboxName()).toBe('warehouse-outbox')
    expect(real.deviceStorage()?.getItem('warehouse.itemEdits')).toBe('real')
    expect(Object.keys(sessionStorage)).toEqual(['warehouse.training.real'])
  })

  it('asks when training was open in a page that is gone', async () => {
    ;(await page()).startTraining(load)
    sessionStorage.clear() // The phone closed the app.
    const asked = await page()
    expect(asked.currentMode()).toBe('ask')
    expect(asked.isTraining()).toBe(false)
    asked.leaveTraining(load)
    expect((await page()).currentMode()).toBe('real')
  })

  it('does not start when the tab can keep nothing', async () => {
    const real = await page()
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(real.startTraining(load)).toBe(false)
    expect(load).not.toHaveBeenCalled()
    blocked.mockRestore()
  })

  it('leaves no mark when the start failed half way', async () => {
    const real = await page()
    const set = Storage.prototype.setItem
    for (const full of [localStorage, sessionStorage]) {
      const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        k: string,
        v: string,
      ) {
        if (this === full) throw new Error('full')
        set.call(this, k, v)
      })
      expect(real.startTraining(load)).toBe(false)
      blocked.mockRestore()
      expect((await page()).currentMode()).toBe('real')
    }
  })

  it('loads again a page that comes back alive in a tab of the other mode', async () => {
    const reload = vi.fn()
    const back = (persisted: boolean) =>
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
    const real = await page()
    real.keepToMode(reload)
    back(true)
    expect(reload).not.toHaveBeenCalled()
    real.startTraining(load)
    back(false)
    expect(reload).not.toHaveBeenCalled()
    back(true)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('still asks after another tab chose the real store', async () => {
    ;(await page()).startTraining(load)
    const training = await page()
    training.keepToMode(vi.fn())
    localStorage.clear() // The other tab.
    window.dispatchEvent(new Event('pagehide'))
    const session = sessionStorage.getItem('warehouse.training.on')
    expect(localStorage.getItem('warehouse.training.leftOpen')).toBe(session)
    // Nor does a tab that is told once ask at each reload.
    sessionStorage.clear()
    ;(await page()).leaveTraining(load)
    expect(indexedDB.deleteDatabase).toHaveBeenCalledWith(`warehouse-outbox-training-${session}`)
    localStorage.setItem('warehouse.training.leftOpen', 'x')
    expect((await page()).currentMode()).toBe('real')
  })

  it('marks what leaves the app', async () => {
    const real = await page()
    expect(real.markMessage('طلب')).toBe('طلب')
    real.startTraining(load)
    expect((await page()).markMessage('طلب')).toContain('مش طلب حقيقي')
  })
})
