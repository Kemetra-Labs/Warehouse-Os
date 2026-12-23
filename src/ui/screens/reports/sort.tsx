import { useState, type ReactNode } from 'react'
import styles from './Reports.module.css'

export type SortValue = number | string | null | undefined

/** How each column that can be sorted reads a row. */
export type SortColumns<T> = Readonly<Record<string, (row: T) => SortValue>>

interface Order {
  readonly id: string
  readonly down: boolean
}

const empty = (value: SortValue): boolean => value === null || value === undefined || value === ''

/** Words as Arabic reads them, numbers inside them by size; a blank is last in both directions. */
function compare(a: SortValue, b: SortValue, down: boolean): number {
  if (empty(a) || empty(b)) return Number(empty(a)) - Number(empty(b))
  const up =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b), 'ar', { numeric: true })
  return down ? -up : up
}

export interface SortState {
  /** Set on the column the rows are sorted by. */
  readonly down: boolean | null
  readonly onSort: (biggestFirst: boolean) => void
}

/**
 * A report's rows in the order of the heading that was tapped. The first tap puts the biggest
 * number (or the latest), or the first word, on top; the second turns it round; the third goes back to the
 * report's own order. What is on screen is what is printed.
 */
export function useSort<T>(columns: SortColumns<T>): {
  readonly sorted: (rows: readonly T[]) => readonly T[]
  readonly head: (id: string) => SortState
} {
  const [order, setOrder] = useState<(Order & { readonly first: boolean }) | null>(null)
  return {
    sorted: (rows) => {
      const read = order ? columns[order.id] : undefined
      if (!order || !read) return rows
      return [...rows].sort((a, b) => compare(read(a), read(b), order.down))
    },
    head: (id) => ({
      down: order?.id === id ? order.down : null,
      onSort: (biggestFirst) =>
        setOrder((was) => {
          if (was?.id !== id) return { id, down: biggestFirst, first: true }
          return was.first ? { id, down: !was.down, first: false } : null
        }),
    }),
  }
}

export function SortTh(
  props: SortState & {
    readonly className?: string | undefined
    /** A column of numbers starts with the biggest. */
    readonly numbers?: boolean
    readonly children: ReactNode
  },
) {
  const { down, onSort, className, children, numbers = false } = props
  return (
    <th
      scope="col"
      className={className}
      aria-sort={down === null ? undefined : down ? 'descending' : 'ascending'}
    >
      <button type="button" className={styles.sort} onClick={() => onSort(numbers)}>
        {children}
        <span aria-hidden="true">{down === null ? '' : down ? ' ▼' : ' ▲'}</span>
      </button>
    </th>
  )
}
