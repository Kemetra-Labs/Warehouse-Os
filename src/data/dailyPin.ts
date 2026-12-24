/**
 * The items chosen for today's daily count, kept on the device from the moment the sheet is printed
 * or the count is begun: the paper in the hand and the screen must list the same things, whatever is
 * posted in between.
 */
import { deviceStorage } from '../training/mode'

const KEY = 'warehouse.dailyCount'

export function pinnedDaily(day: string): string | null {
  try {
    const held: unknown = JSON.parse(deviceStorage()?.getItem(KEY) ?? 'null')
    const of = held as { day?: unknown; scope?: unknown } | null
    return of?.day === day && typeof of.scope === 'string' ? of.scope : null
  } catch {
    return null
  }
}

export function pinDaily(day: string, scope: string): void {
  try {
    deviceStorage()?.setItem(KEY, JSON.stringify({ day, scope }))
  } catch {
    // Without storage the choice is made anew each time.
  }
}
