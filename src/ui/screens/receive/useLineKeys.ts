import { useState } from 'react'

export interface LineKeys {
  /** The key of line `n` (1..N): it stays with the line when others are removed or put back. */
  keyOf(n: number): number
  /** Line `n` is being removed. Returns its key, to put it back with. */
  remove(n: number): number
  /** The line that had `key` is going back in as line `n`. */
  restore(n: number, key: number): void
}

interface Keys {
  readonly next: number
  readonly list: readonly number[]
}

/** `keys` with one for each of `count` lines: new lines are always added at the end. */
function fill(keys: Keys, count: number): Keys {
  const missing = Math.max(0, count - keys.list.length)
  if (missing === 0) return keys
  const added = Array.from({ length: missing }, (_, i) => keys.next + i)
  return { next: keys.next + missing, list: [...keys.list, ...added] }
}

/**
 * Receipt lines are numbered 1..N and renumbered when one goes or comes back, so the number can't
 * be the React key: a row would show the next line with what was being typed in this one.
 */
export function useLineKeys(count: number): LineKeys {
  const [stored, setStored] = useState<Keys>({ next: 0, list: [] })
  const keys = fill(stored, count)
  if (keys !== stored) setStored(keys)
  return {
    keyOf: (n) => keys.list[n - 1] ?? -n,
    remove(n) {
      setStored({ ...keys, list: keys.list.filter((_, i) => i !== n - 1) })
      return keys.list[n - 1] ?? -n
    },
    restore(n, key) {
      const at = n - 1
      setStored({ ...keys, list: [...keys.list.slice(0, at), key, ...keys.list.slice(at)] })
    },
  }
}
