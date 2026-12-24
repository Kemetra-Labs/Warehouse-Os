import { describe, expect, it } from 'vitest'
import { restoreChanges } from '../../../src/data/restoreChanges'
import type { StoredEntry } from '../../../src/domain/entry'
import { entrySchema } from '../../../src/domain/types'
import type { BackupEntry, BackupItem } from '../../../src/excel/readBackup'
import { item, mov, ts } from '../../helpers/exportFixtures'

const entry = (id: string, day: string, over: Parameters<typeof mov>[0]): StoredEntry => {
  const { postedAt: _p, ...m } = mov({ ...over, id: `${id}-L1`, businessDate: day })
  return {
    ...entrySchema.parse({
      kind: 'receipt',
      businessDate: day,
      postedAt: ts(Date.parse(day)),
      createdBy: 'u',
      deviceId: 'd',
      movements: [m],
    }),
    id,
  }
}
const asBackup = ({ postedAt: _p, originalPostedAt: _o, ...e }: StoredEntry): BackupEntry => ({
  ...e,
  postedAtMs: Date.parse(e.businessDate),
  originalPostedAtMs: null,
})
const { updatedAt: _u, ...second } = item('SCR-02')
const NEW: BackupItem = { ...second, priceSetAtMs: null }
const bought = (id: string) => ({ source: { kind: 'receipt' as const, id } })

describe('restoreChanges', () => {
  const held = {
    items: [item('SCR-01')],
    entries: [entry('r1', '2026-10-01', { qty: 5, priceMinor: 100, ...bought('r1') })],
  }

  it('says what balance and price an item gets, and the balance of a new one', () => {
    const added = [
      entry('r2', '2026-10-02', { qty: 3, priceMinor: 200, ...bought('r2') }),
      entry('r3', '2026-10-02', { itemCode: 'SCR-02', qty: 7 }),
    ].map(asBackup)
    expect(restoreChanges(held, { items: [NEW], entries: added })).toEqual({
      newItems: [{ code: 'SCR-02', name: 'صنف SCR-02', balance: 7 }],
      stock: [{ code: 'SCR-01', name: 'صنف SCR-01', before: 5, after: 8 }],
      prices: [{ code: 'SCR-01', name: 'صنف SCR-01', beforeMinor: 100, afterMinor: 200 }],
    })
  })

  it('does not count twice what the device already shows', () => {
    const again = { items: [], entries: held.entries.map(asBackup) }
    expect(restoreChanges(held, again)).toEqual({ newItems: [], stock: [], prices: [] })
  })
})
