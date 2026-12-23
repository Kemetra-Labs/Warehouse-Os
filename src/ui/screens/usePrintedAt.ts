import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'

/** The moment the paper is made: a screen left open can have been open since yesterday. */
export function usePrintedAt(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const read = (): void => flushSync(() => setNow(new Date()))
    window.addEventListener('beforeprint', read)
    return () => window.removeEventListener('beforeprint', read)
  }, [])
  return now
}
