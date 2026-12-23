import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { cairoToday, isRealDay } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import styles from './Reports.module.css'

/** A year still being typed passes through 0002 and 0020: real days, but not ones meant. */
export const isMeant = (day: string): boolean => isRealDay(day) && day >= '2000'

export interface Period {
  /** `YYYY-MM-DD`, both included, `from` never after `to`. */
  readonly from: string
  readonly to: string
  readonly params: URLSearchParams
  /** Changes the address; an empty value is taken off it. */
  readonly set: (next: Record<string, string>) => void
  /** The two date fields. */
  readonly fields: ReactNode
}

/**
 * The days of a report, kept in the address. What is typed stays as it was typed, so a half-typed
 * year or two days the wrong way round never rewrite the other field.
 */
export function usePeriod(usualFrom: string): Period {
  const [params, setParams] = useSearchParams()
  const today = cairoToday()
  const typed = { from: params.get('from') ?? usualFrom, to: params.get('to') ?? today }
  const start = isMeant(typed.from) ? typed.from : usualFrom
  const end = isMeant(typed.to) ? typed.to : today
  const [from, to] = start <= end ? [start, end] : [end, start]
  const set = (next: Record<string, string>): void => {
    const all = { ...Object.fromEntries(params), ...typed, ...next }
    setParams(Object.fromEntries(Object.entries(all).filter(([, v]) => v !== '')), {
      replace: true,
    })
  }
  const field = (name: 'from' | 'to', label: string, usual: string): ReactNode => (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        type="date"
        value={isRealDay(typed[name]) ? typed[name] : usual}
        max={today}
        onChange={(e) => set({ [name]: e.target.value })}
      />
      {isRealDay(typed[name]) && !isMeant(typed[name]) ? (
        <small>السنة ناقصة، فالكشف ماشي على {formatDay(usual)}</small>
      ) : null}
    </label>
  )
  return {
    from,
    to,
    params,
    set,
    fields: (
      <>
        {field('from', 'من يوم', usualFrom)}
        {field('to', 'لحد يوم', today)}
      </>
    ),
  }
}
