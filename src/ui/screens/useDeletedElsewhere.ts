import { useEffect, useState } from 'react'
import type { DraftAutosave } from './useDraftAutosave'

/**
 * True once a draft the store held is gone from it: deleted on another device. Saving stops, so
 * what this screen still holds does not bring it back.
 */
export function useDeletedElsewhere<T>(
  held: boolean,
  { pause, resume }: DraftAutosave<T>,
): boolean {
  const [seen, setSeen] = useState(held)
  if (held && !seen) setSeen(true)
  const gone = seen && !held
  useEffect(() => {
    if (!gone) return
    pause()
    return resume
  }, [gone, pause, resume])
  return gone
}
