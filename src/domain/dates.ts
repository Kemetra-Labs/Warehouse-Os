const CAIRO_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The calendar day in Cairo as `YYYY-MM-DD`, whatever the device time zone is. */
export function cairoToday(now: Date = new Date()): string {
  return CAIRO_DAY.format(now)
}

/**
 * The last day an expiry covers: `YYYY-MM-DD` as is, `YYYY-MM` -> the last day of that month.
 * Null for a value that is not a date.
 */
export function expiryEndDay(expiry: string): string | null {
  const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiry)
  if (full) return expiry
  const month = /^(\d{4})-(\d{2})$/.exec(expiry)
  if (!month) return null
  const year = Number(month[1])
  const m = Number(month[2])
  if (m < 1 || m > 12) return null
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate()
  return `${expiry}-${String(last).padStart(2, '0')}`
}

/** Milliseconds from a Firestore Timestamp, a Date or a `{seconds, nanoseconds}` shape; 0 otherwise. */
export function toMillis(ts: unknown): number {
  if (typeof ts !== 'object' || ts === null) return 0
  const o = ts as { toMillis?: unknown; seconds?: unknown; nanoseconds?: unknown }
  if (typeof o.toMillis === 'function') return Number((o.toMillis as () => number)())
  if (ts instanceof Date) return ts.getTime()
  if (typeof o.seconds === 'number') {
    return o.seconds * 1000 + Math.floor(Number(o.nanoseconds ?? 0) / 1_000_000)
  }
  return 0
}
