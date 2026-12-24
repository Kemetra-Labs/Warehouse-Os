import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocationsView } from '../../../src/ui/screens/Locations'
import { buttonByText, click, flush, inputByLabel, type } from '../../helpers/dom'
import { item } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PLACED = item('SCR-01', { page: 1, location: 'رف 1' })
const ITEMS = [item('PLT-01', { page: 3 }), item('PLT-02', { page: 4 }), PLACED]
let host: HTMLDivElement
let root: Root
const onPlace = vi.fn()

beforeEach(() => {
  onPlace.mockReset().mockResolvedValue(true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const mount = (items = ITEMS): void =>
  act(() => root.render(<LocationsView items={items} onPlace={onPlace} />))
const save = (): HTMLButtonElement | null => host.querySelector('button')

describe('LocationsView', () => {
  it('starts with the items that have no place, and puts the ticked ones in one', async () => {
    mount()
    expect(host.querySelectorAll('ul li')).toHaveLength(2)
    expect(save()?.disabled).toBe(true)
    click(inputByLabel(host, 'علّم على الكل'))
    type(inputByLabel(host, 'المكان'), ' رف ٣ ')
    click(buttonByText(host, 'سجّل 2 صنف'))
    await flush()
    expect(onPlace).toHaveBeenCalledExactlyOnceWith(['PLT-01', 'PLT-02'], 'رف 3')
    expect(host.querySelector('[role=status]')?.textContent).toContain('اتسجّل 2 صنف في «رف 3»')
  })

  it('takes items off their place with an empty one', async () => {
    mount([PLACED])
    click(host.querySelector('ul input'))
    click(buttonByText(host, 'شيل المكان من 1 صنف'))
    await flush()
    expect(onPlace).toHaveBeenCalledExactlyOnceWith(['SCR-01'], '')
  })

  it('says when the server refused, and keeps what was ticked', async () => {
    onPlace.mockResolvedValue(false)
    mount()
    click(host.querySelector('ul input'))
    type(inputByLabel(host, 'المكان'), 'رف 3')
    click(save())
    expect(inputByLabel(host, 'المكان')?.disabled).toBe(true)
    await flush()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('السيرفر رفض')
    expect(host.querySelector<HTMLInputElement>('ul input')?.checked).toBe(true)
  })
})
