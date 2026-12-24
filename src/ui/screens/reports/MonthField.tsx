import { useMemo } from 'react'
import { isMonth, previousMonth } from '../../../domain/reports'
import type { MovementRow } from '../../../domain/entry'
import styles from './Reports.module.css'
import { monthLabel } from './text'

/** The month asked for in the address, or the last one that is over. */
export const askedMonth = (params: URLSearchParams, today: string): string => {
  const asked = params.get('month') ?? ''
  return isMonth(asked) ? asked : previousMonth(today)
}

/** Every month from the first movement to this one, newest first. */
function monthsSince(first: string, today: string): string[] {
  const out = [today.slice(0, 7)]
  while ((out[out.length - 1] ?? '') > first.slice(0, 7) && out.length < 120)
    out.push(previousMonth(out[out.length - 1] ?? today))
  return out
}

/** The month of a report: any the store has movements in. */
export function MonthField(props: {
  readonly month: string
  readonly today: string
  readonly movements: readonly MovementRow[]
  readonly onChange: (month: string) => void
}) {
  const { month, today, movements, onChange } = props
  const months = useMemo(() => {
    const first = movements.reduce((min, m) => (m.businessDate < min ? m.businessDate : min), today)
    return [...new Set([...monthsSince(first, today), month])].sort().reverse()
  }, [movements, today, month])
  return (
    <label className={styles.field}>
      <span>الشهر</span>
      <select value={month} onChange={(e) => onChange(e.target.value)}>
        {months.map((m) => (
          <option key={m} value={m}>
            {monthLabel(m)}
          </option>
        ))}
      </select>
    </label>
  )
}
