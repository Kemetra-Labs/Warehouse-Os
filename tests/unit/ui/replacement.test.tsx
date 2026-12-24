import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Replacement from '../../../src/ui/screens/reports/Replacement'
import { buttonByText, click, type } from '../../helpers/dom'
import { item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ movements: [] as unknown[], rows: [] as unknown[] }))
vi.mock('../../../src/data/DataProvider', () => ({
  useData: () => ({ movements: mocks.movements }),
}))
vi.mock('../../../src/data/useLedger', () => ({ useLedger: () => ({ rows: mocks.rows }) }))

const got = (itemCode: string, supplier: string, expiry: string, batchNo: string) =>
  mov({ itemCode, supplier, expiry, batchNo, source: { kind: 'receipt', id: batchNo } })

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00Z') })
  mocks.rows = ['SCR-01', 'SCR-02', 'SCR-03'].map((code) => ({ item: item(code), balance: 9 }))
  mocks.movements = [
    got('SCR-01', 'النيل', '2027-02', 'N1'),
    got('SCR-02', 'النيل', '2026-11', 'N2'),
    got('SCR-01', 'النيل', '2027-05', 'N3'),
    got('SCR-03', 'الأمل', '2027-01', 'A1'),
  ]
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const mount = (query = ''): void =>
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[`/${query}`]}>
        <Replacement />
      </MemoryRouter>,
    ),
  )
const printed = () =>
  [...host.querySelectorAll('tbody tr')].map((tr) => {
    const cells = [...tr.querySelectorAll('td')].map((td) => td.textContent)
    return [cells[4], cells.at(-1)]
  })
const field = (batch: string) => host.querySelector(`input[aria-label$="تشغيلة ${batch}"]`)

describe('the request to replace', () => {
  it('asks for the company first, and holds only its batches', () => {
    mount()
    expect(host.textContent).toContain('الأمل')
    expect(buttonByText(host, 'اطبع')?.disabled).toBe(true)
    click([...host.querySelectorAll('a')].find((a) => a.textContent?.includes('النيل')) ?? null)
    expect(printed()).toEqual([
      ['N2', '5'],
      ['N1', '5'],
    ])
    expect(buttonByText(host, 'اطبع')?.disabled).toBe(false)
  })

  it('prints and sends what was ticked, with the quantity typed', () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    mount('?company=النيل')
    type(field('N1'), '٣')
    click(host.querySelector('input[type=checkbox]'))
    expect(printed()).toEqual([['N1', '3']])
    click(buttonByText(host, 'واتساب'))
    const text = decodeURIComponent(String(opened.mock.calls[0]?.[0]))
    expect(text).toContain('N1')
    expect(text).toContain('3 قطع')
    expect(text).not.toMatch(/N2|A1/)
    opened.mockRestore()
  })

  it('goes nowhere with a quantity that cannot be there', () => {
    mount('?company=النيل')
    type(field('N1'), '6')
    expect(host.querySelector('[role=status]')?.textContent).toContain('لحد 5')
    expect(buttonByText(host, 'اطبع')?.disabled).toBe(true)
    expect(buttonByText(host, 'واتساب')?.disabled).toBe(true)
    expect(printed()[1]).toEqual(['N1', ''])
  })

  it('names the only company, and keeps it when a longer period brings another', () => {
    mocks.movements = [
      got('SCR-01', 'النيل', '2027-02', 'N1'),
      got('SCR-03', 'الأمل', '2027-05', 'A1'),
    ]
    mount()
    const [company, days] = host.querySelectorAll('select')
    expect(company?.value).toBe('النيل')
    type(field('N1'), '2')
    act(() => {
      days!.value = '180'
      days!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.querySelector('select')?.options).toHaveLength(3)
    expect(printed()).toEqual([['N1', '2']])
  })

  it('looks further ahead when asked, sharing the balance between the batches', () => {
    mount('?company=النيل&days=180')
    expect(printed()).toEqual([
      ['N2', '5'],
      ['N1', '5'],
      ['N3', '4'],
    ])
  })
})
