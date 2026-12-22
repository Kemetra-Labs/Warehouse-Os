import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoriesView } from '../../../src/ui/screens/Categories'
import { buttonByText, click, flush, inputByLabel, type } from '../../helpers/dom'
import { item } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ITEMS = [
  item('PLT-01', { page: 3, category: 'شرائح' }),
  item('PLT-02', { page: 4, category: 'شرائح' }),
  item('SCR-01', { page: 1, category: 'مسامير' }),
]
let host: HTMLDivElement
let root: Root
const onMove = vi.fn()

beforeEach(() => {
  onMove.mockReset().mockResolvedValue(true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const mount = (counting: string[] = []): void =>
  act(() =>
    root.render(<CategoriesView items={ITEMS} counting={new Set(counting)} onMove={onMove} />),
  )
const move = (): HTMLButtonElement | null => buttonByText(host, 'انقل')

describe('CategoriesView', () => {
  it('moves the chosen items to a new category, its name trimmed', async () => {
    mount()
    expect(move()?.disabled).toBe(true)
    click(host.querySelector('ul input'))
    type(inputByLabel(host, 'انقل لفئة'), ' شرائح صغيرة ')
    click(move())
    await flush()
    expect(onMove).toHaveBeenCalledExactlyOnceWith(['PLT-01'], 'شرائح صغيرة')
    expect(host.querySelector('[role=status]')?.textContent).toContain('اتنقل 1 صنف')
  })

  it('moves a whole category at once, and not to itself', () => {
    mount()
    click(inputByLabel(host, 'كل الأصناف'))
    type(inputByLabel(host, 'انقل لفئة'), 'شرائح')
    expect(move()?.disabled).toBe(true)
    type(inputByLabel(host, 'انقل لفئة'), 'مسامير')
    click(move())
    expect(onMove).toHaveBeenCalledWith(['PLT-01', 'PLT-02'], 'مسامير')
  })

  it('moves nothing until the open counts are known', () => {
    act(() =>
      root.render(
        <CategoriesView items={ITEMS} counting={new Set()} countsKnown={false} onMove={onMove} />,
      ),
    )
    click(inputByLabel(host, 'كل الأصناف'))
    type(inputByLabel(host, 'انقل لفئة'), 'مسامير')
    expect(move()?.disabled).toBe(true)
  })

  it('leaves a category alone while a count of it is open', () => {
    mount(['مسامير'])
    click(inputByLabel(host, 'كل الأصناف'))
    type(inputByLabel(host, 'انقل لفئة'), 'مسامير')
    expect(move()?.disabled).toBe(true)
    expect(host.querySelector('[role=alert]')?.textContent).toContain('جرد مفتوح')
  })
})
