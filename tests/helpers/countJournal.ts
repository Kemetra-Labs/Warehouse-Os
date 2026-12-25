import { planCancel } from '../../src/domain/cancel'
import { bookMark, newCountDraft, setCount, setCountReason } from '../../src/domain/count'
import { cairoToday } from '../../src/domain/dates'
import {
  cancelEntry,
  countEntry,
  project,
  type MovementRow,
  type StoredEntry,
} from '../../src/domain/entry'
import { itemBalances } from '../../src/domain/ledger'
import { repeatedShortages } from '../../src/domain/repeatedShortages'
import { entrySchema } from '../../src/domain/types'
import { issueDoc, item, mov } from './exportFixtures'

const CTX = { uid: 'owner', deviceId: 'dev' }
/** Noon in Cairo, or an hour after it, on a day of 2026 written `MM-DD`. */
export const noon = (day: string, hour = 0): number =>
  Date.parse(`2026-${day}T10:00:00Z`) + hour * 3.6e6

type Counted = Record<string, number | readonly [counted: number, reason: string]>

/** A small journal, written the way the app writes one: each count knows what was posted before. */
export class CountJournal {
  readonly entries: StoredEntry[] = []

  private get view() {
    return project({ items: [], entries: this.entries, drafts: [] })
  }

  /** Movements of one entry, posted at noon of `posted` (its own day unless it came late). */
  post(day: string, moves: readonly Partial<MovementRow>[], posted = noon(day)): this {
    const businessDate = `2026-${day}`
    const movements = moves.map((m) => {
      const { postedAt: _p, ...rest } = mov({ businessDate, itemCode: 'A', ...m })
      return rest
    })
    this.add(movements[0]!.id, posted, {
      kind: 'manual',
      businessDate,
      createdBy: 'owner',
      deviceId: 'dev',
      movements,
    })
    return this
  }

  receive(day: string, qty: number, itemCode = 'A'): this {
    return this.post(day, [{ qty, itemCode, source: { kind: 'receipt', id: `r-${day}` } }])
  }

  issue(day: string, qty: number, id: string, posted = noon(day)): this {
    return this.post(
      day,
      [{ type: 'صرف', qty, reference: `دفعة ${id}`, source: { kind: 'issue', id } }],
      posted,
    )
  }

  /** Counts at 13:00 of the day and posts an hour later, or whenever `posted` says. */
  count(
    id: string,
    day: string,
    counted: Counted,
    posted = noon(day, 2),
    seen?: CountJournal,
  ): this {
    const { movements } = (seen ?? this).view
    const balances = itemBalances(movements)
    let draft = newCountDraft('', `2026-${day}`)
    for (const [code, what] of Object.entries(counted)) {
      const [qty, reason] = typeof what === 'number' ? [what, null] : what
      draft = setCount(draft, code, qty, {
        bookQty: balances.get(code) ?? 0,
        ...bookMark(movements.filter((m) => m.itemCode === code)),
        priceMinor: 100,
        nowMs: noon(day, 1),
      })
      if (reason !== null) draft = setCountReason(draft, code, reason)
    }
    this.add(id, posted, countEntry(id, draft, cairoToday(new Date(posted)), CTX))
    return this
  }

  cancel(id: string, day: string): this {
    const { movements } = this.view
    const planned = planCancel({
      kind: 'count',
      docId: id,
      status: 'posted',
      reason: 'غلط',
      today: `2026-${day}`,
      uid: 'owner',
      deviceId: 'dev',
      movements,
      expectedMovements: movements.filter((m) => m.source.id === id).length,
    })
    if (!planned.ok) throw new Error(planned.problem.message)
    const made = cancelEntry(id, planned.plan, `2026-${day}`, CTX)
    this.add(made.id, noon(day), made.entry)
    return this
  }

  copy(): CountJournal {
    const made = new CountJournal()
    made.entries.push(...this.entries)
    return made
  }

  /** What the screens would read. */
  data() {
    const { movements, counts } = this.view
    return {
      items: [
        item('A', { size: '30' }),
        item('B', { size: '40' }),
        item('C', { size: '50' }),
        item('Z', { category: 'شرائح' }),
      ],
      movements,
      counts,
      issueBatches: [issueDoc({ id: 'i1', rep: 'أحمد', permits: ['77'] })],
    }
  }

  report(from = '2026-01-01') {
    return repeatedShortages({ ...this.data(), from })
  }

  private add(id: string, ms: number, entry: object): void {
    const postedAt = { toMillis: () => ms }
    this.entries.push({ ...entrySchema.parse({ ...entry, postedAt }), id })
  }
}

/** Twenty came; 3 short in March, 2 short in June. */
export const twice = (): CountJournal =>
  new CountJournal()
    .receive('01-10', 20)
    .issue('02-01', 5, 'i0')
    .count('c1', '03-01', { A: 12 })
    .issue('04-01', 4, 'i1')
    .receive('05-01', 10)
    .count('c2', '06-01', { A: 16 })
