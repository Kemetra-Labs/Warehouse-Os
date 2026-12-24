import { useSyncExternalStore } from 'react'
import { needsChoice } from '../domain/itemEdits'
import { getItemEdits } from './itemEdits'

/** How many items wait for a person to pick between two devices' edits. */
export function useItemClashCount(): number {
  const store = getItemEdits()
  const count = (): number => Object.values(store.getState()).filter(needsChoice).length
  return useSyncExternalStore(store.subscribe, count)
}
