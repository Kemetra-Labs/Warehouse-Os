import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SortTh, useSort, type SortColumns } from '../../../src/ui/screens/reports/sort'
import { buttonByText, click } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Row {
  readonly name: string
  readonly value: number | null
}
const ROWS: readonly Row[] = [
  { name: 'مسمار', value: 5 },
  { name: 'شريحة', value: null },
  { name: 'برغي', value: 40 },
]
const SORTS: SortColumns<Row> = { name: (r) => r.name, value: (r) => r.value }

function Table() {
  const { sorted, head } = useSort(SORTS)
  return (
    <table>
      <thead>
        <tr>
          <SortTh {...head('name')}>الصنف</SortTh>
          <SortTh {...head('value')} numbers>
            القيمة
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {sorted(ROWS).map((r) => (
          <tr key={r.name}>
            <td>{r.name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

let host: HTMLDivElement
let root: Root
const names = (): (string | null)[] => [...host.querySelectorAll('td')].map((td) => td.textContent)
const tap = (label: string): void => click(buttonByText(host, label))

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<Table />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('a report sorted by its heading', () => {
  it('puts the biggest number first, turns round, then goes back; a blank stays last', () => {
    tap('القيمة')
    expect(names()).toEqual(['برغي', 'مسمار', 'شريحة'])
    expect(host.querySelector('[aria-sort]')?.getAttribute('aria-sort')).toBe('descending')
    tap('القيمة')
    expect(names()).toEqual(['مسمار', 'برغي', 'شريحة'])
    tap('القيمة')
    expect(names()).toEqual(['مسمار', 'شريحة', 'برغي'])
    expect(host.querySelector('[aria-sort]')).toBeNull()
  })

  it('reads words in Arabic order first', () => {
    tap('الصنف')
    expect(names()).toEqual(['برغي', 'شريحة', 'مسمار'])
  })
})
