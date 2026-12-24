import type { NewEntry } from '../domain/types'

/** Which device posted it, and as whom, does not make a document different. */
const IGNORED = new Set(['deviceId', 'createdBy'])

/** The value with its keys sorted, and `undefined` as the `null` Firestore stores for it. */
function canonical(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  return Object.keys(record)
    .filter((k) => !IGNORED.has(k))
    .sort()
    .map((k) => [k, canonical(record[k])])
}

const movementIds = (list: unknown): unknown[] =>
  Array.isArray(list) ? list.map((m) => (m as { id?: unknown } | null)?.id ?? null) : []

/** Whether two values are one content, whatever the order of their keys. */
export const sameContent = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

/**
 * Whether the entry the server holds is the one this device meant to post. Movement ids are not
 * enough: they are only `{draft id}-L{n}`, so the same draft posted from two devices with other
 * quantities has the same ids. Two cancels of one document always reverse the same movements, so
 * there the ids do decide: another reason is not another cancel.
 */
export function sameEntry(held: Readonly<Record<string, unknown>>, mine: NewEntry): boolean {
  const pick = (e: Readonly<Record<string, unknown>>): unknown =>
    mine.kind === 'cancel'
      ? [e.kind, e.target, movementIds(e.movements)]
      : [e.kind, e.businessDate, e.movements, e.receipt, e.issue, e.count]
  return sameContent(pick(held), pick({ ...mine }))
}
