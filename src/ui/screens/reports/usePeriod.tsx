import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { expiryEndDay, isRealDay } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { previousMonth } from '../../../domain/reports'
import { useCairoToday } from '../../useCairoToday'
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
  /** The ready periods, and the two date fields for any other. */
  readonly fields: ReactNode
}

/**
 * The days of a report, kept in the address. What is typed stays as it was typed, so a half-typed
 * year or two days the wrong way round never rewrite the other field.
 */
export function usePeriod(usualFrom: string): Period {
  const [params, setParams] = useSearchParams()
  const today = useCairoToday()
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
      <PeriodPicker today={today} from={from} to={to} onPick={set}>
        {field('from', 'من يوم', usualFrom)}
        {field('to', 'لحد يوم', today)}
      </PeriodPicker>
    ),
  }
}

/** The periods asked for most: this month, the one before it, and the last three. */
function readyPeriods(today: string) {
  const last = previousMonth(today)
  return [
    { label: 'الشهر ده', from: `${today.slice(0, 7)}-01`, to: today },
    { label: 'اللي فات', from: `${last}-01`, to: expiryEndDay(last) ?? today },
    { label: '3 شهور', from: `${previousMonth(last)}-01`, to: today },
  ]
}

function PeriodPicker({
  today,
  from,
  to,
  onPick,
  children,
}: {
  readonly today: string
  readonly from: string
  readonly to: string
  readonly onPick: (next: Record<string, string>) => void
  /** The two date fields. */
  readonly children: ReactNode
}) {
  const ready = readyPeriods(today)
  const at = ready.findIndex((p) => p.from === from && p.to === to)
  // Opened by hand, or because the days asked for are none of the ready ones. It stays open while
  // a date is typed, even if the days pass through a ready period.
  const [own, setOwn] = useState(at < 0)
  const open = own || at < 0
  return (
    <div className={styles.period} role="group" aria-label="المدة">
      <div className={styles.seg}>
        {ready.map((p, i) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={!open && i === at}
            onClick={() => {
              setOwn(false)
              onPick({ from: p.from, to: p.to })
            }}
          >
            {p.label}
          </button>
        ))}
        <button type="button" aria-pressed={open} onClick={() => setOwn(true)}>
          أيام تانية
        </button>
      </div>
      {open ? <div className={styles.own}>{children}</div> : null}
    </div>
  )
}
