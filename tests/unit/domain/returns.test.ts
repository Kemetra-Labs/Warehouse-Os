import { describe, expect, it } from 'vitest'
import { planCancel } from '../../../src/domain/cancel'
import {
  cancelEntry,
  issueEntry,
  manualEntry,
  project,
  type StoredEntry,
} from '../../../src/domain/entry'
import { toPostBatch } from '../../../src/domain/issue'
import { addRequested, addSubstitute } from '../../../src/domain/issueEdit'
import { describeDocument } from '../../../src/domain/itemHistory'
import { itemBalances } from '../../../src/domain/ledger'
import { buildMovementViews } from '../../../src/domain/movementsView'
import { demandOf } from '../../../src/domain/reports'
import {
  extraReturns,
  planReturn,
  returnableLines,
  returnsOfBatch,
  type BatchMovement,
} from '../../../src/domain/returns'
import { entrySchema, type NewEntry } from '../../../src/domain/types'
import { draftOf, priced, stockOf, TODAY } from '../../helpers/issueFixtures'

const CTX = { uid: 'owner', deviceId: 'dev' }
const RETURN = { batchId: 'b', today: TODAY, ...CTX }
const A = priced('A', 1000)
const B = priced('B', 2000)

const stored = (id: string, entry: NewEntry, ms: number): StoredEntry => ({
  ...entrySchema.parse({ ...entry, postedAt: { toMillis: () => ms } }),
  id,
})
const stock = stockOf([
  { code: 'A', qty: 3 },
  { code: 'B', qty: 9 },
])
/** Five of A asked for: three went out, and two of B in place of the rest. */
const draft = addSubstitute(addRequested(draftOf(), A, 5, stock), 'A', 'B', 2, stock)
const batch = toPostBatch(draft, { id: 'b', items: [A, B], ...CTX })
const issue = stored('b', issueEntry(draft, batch, CTX), 1)
const movementsOf = (entries: readonly StoredEntry[]): readonly BatchMovement[] =>
  project({ items: [], entries, drafts: [] }).movements

function giveBack(entries: readonly StoredEntry[], code: string, qty: number): StoredEntry[] {
  const lines = returnableLines(movementsOf(entries), 'b')
  const line = lines.find((l) => l.movement.itemCode === code)!
  const plan = planReturn(lines, new Map([[line.movement.id, qty]]), RETURN)
  if (!plan.ok) throw new Error(plan.problems[0]?.message)
  return plan.returns.map((r) => stored(r.id, manualEntry(r.id, r.movement), 2))
}

describe('a return against its batch', () => {
  const [first] = giveBack([issue], 'B', 1)
  const after = [issue, first!]

  it('goes back at the price it was issued at, and names the batch', () => {
    const [m] = returnsOfBatch(movementsOf(after), 'b')
    expect(m).toMatchObject({ type: 'مرتجع', itemCode: 'B', qty: 1, priceMinor: 2000 })
    expect(m).toMatchObject({ reference: 'دفعة 14', substituteFor: { itemCode: 'A', qty: 1 } })
    expect(describeDocument(m!)).toMatchObject({ link: '/issue/b' })
    const views = buildMovementViews(movementsOf(after), {
      items: [],
      receipts: [],
      issueBatches: [],
      millisOf: () => 1,
    })
    expect(views.find((v) => v.id === m!.id)).toMatchObject({
      docLabel: 'رجع من المندوب · دفعة 14',
      link: '/issue/b',
    })
  })

  it('leaves only the rest to come back, and a second return has its own id', () => {
    const line = returnableLines(movementsOf(after), 'b').find((l) => l.movement.itemCode === 'B')
    expect(line).toMatchObject({ issued: 2, returned: 1, left: 1 })
    const [second] = giveBack(after, 'B', 1)
    expect(second!.id).not.toBe(first!.id)
    // The same return typed on the other device is the same document.
    expect(giveBack([issue], 'B', 1)[0]!.id).toBe(first!.id)
  })

  it('refuses nothing, and more than went out', () => {
    const lines = returnableLines(movementsOf([issue]), 'b')
    const id = lines[0]!.movement.id
    expect(planReturn(lines, new Map(), RETURN).ok).toBe(false)
    expect(planReturn(lines, new Map([[id, 99]]), RETURN).ok).toBe(false)
  })

  it('two devices with no network: each return counts, and what is beyond the issue is told', () => {
    const all = [issue, ...giveBack([issue], 'A', 2), ...giveBack([issue], 'A', 3)]
    expect(new Set(all.map((e) => e.id)).size).toBe(3)
    expect(extraReturns(movementsOf(all.slice(0, 2)), 'b')).toEqual([])
    expect(extraReturns(movementsOf(all), 'b')).toEqual([{ itemCode: 'A', qty: 2 }])
  })

  it('does not count for another item that took the line’s place', () => {
    const other = { ...issue, movements: issue.movements.map((m) => ({ ...m, itemCode: 'C' })) }
    const all = movementsOf([other, first!])
    expect(returnableLines(all, 'b').every((l) => l.returned === 0)).toBe(true)
    expect(extraReturns(all, 'b')).toEqual([{ itemCode: 'B', qty: 1 }])
  })

  it('is not asked for again in the reorder list', () => {
    expect(demandOf(project({ items: [], entries: after, drafts: [] }).movements).get('A')).toBe(4)
  })

  it('goes with its batch when that is cancelled: nothing comes back twice', () => {
    const outcome = planCancel({
      kind: 'issue',
      docId: 'b',
      status: 'posted',
      reason: 'غلط',
      today: TODAY,
      ...CTX,
      movements: movementsOf(after),
      expectedMovements: 2,
    })
    if (!outcome.ok) throw new Error(outcome.problem.code)
    const { id, entry } = cancelEntry('b', outcome.plan, TODAY, CTX)
    const all = movementsOf([...after, stored(id, entry, 3)])
    expect([...itemBalances(all).values()]).toEqual([0, 0])
    expect(returnsOfBatch(all, 'b')).toEqual([])
  })
})
