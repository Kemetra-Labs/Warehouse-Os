import { describe, expect, it } from 'vitest'
import { pricesInUse } from '../../../src/domain/entry'
import {
  monthsBefore,
  percentChange,
  priceChanges,
  pricesBeforeReceipts,
  priceTrail,
  type PricePoint,
} from '../../../src/domain/prices'
import { item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const at = (day: string, hour = '10'): object => ts(Date.parse(`${day}T${hour}:00:00Z`))
const bought = (
  id: string,
  day: string,
  priceMinor: number,
  over: Parameters<typeof mov>[0] = {},
) =>
  mov({
    id: `${id}-L1`,
    businessDate: day,
    postedAt: at(day),
    priceMinor,
    supplier: 'النيل',
    source: { kind: 'receipt', id },
    ...over,
  })
const brief = (trail: readonly PricePoint[]) => trail.map((p) => [p.day, p.priceMinor, p.how])
const SCREW = item('SCR-01', { priceMinor: 1000 })

describe('the prices of an item', () => {
  it('starts from its own price, and lists only what changed', () => {
    const trail = priceTrail(SCREW, [
      bought('r2', '2026-11-05', 1200),
      bought('r1', '2026-10-05', 1000),
      bought('r3', '2026-11-20', 1200),
      bought('r4', '2026-12-01', 1100, { supplier: 'الأمل' }),
    ])
    expect(brief(trail)).toEqual([
      [null, 1000, 'start'],
      ['2026-11-05', 1200, 'receipt'],
      ['2026-12-01', 1100, 'receipt'],
    ])
    expect(trail.at(-1)).toMatchObject({ supplier: 'الأمل', receiptId: 'r4' })
  })

  it('leaves out a cancelled receipt', () => {
    const undo = mov({ type: 'تسوية', qty: -5, reverses: 'r1-L1' })
    expect(brief(priceTrail(SCREW, [bought('r1', '2026-10-05', 1300), undo]))).toEqual([
      [null, 1000, 'start'],
    ])
  })

  it('puts the price written by hand in its place, over what an older movement cost', () => {
    const manual = item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-11-10') })
    const issue = mov({
      type: 'صرف',
      businessDate: '2026-09-01',
      postedAt: at('2026-09-01'),
      priceMinor: 900,
      source: { kind: 'issue', id: 'b1' },
    })
    expect(
      brief(
        priceTrail(manual, [
          bought('r1', '2026-10-05', 1000),
          issue,
          bought('r2', '2026-12-01', 1600),
        ]),
      ),
    ).toEqual([
      [null, 900, 'start'],
      ['2026-10-05', 1000, 'receipt'],
      ['2026-11-10', 1500, 'manual'],
      ['2026-12-01', 1600, 'receipt'],
    ])
  })

  it('does not make up a first price it never knew', () => {
    const manual = item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-11-10') })
    expect(brief(priceTrail(manual, []))).toEqual([['2026-11-10', 1500, 'manual']])
  })

  it('takes the old price from a movement of the same day, posted before the edit', () => {
    const manual = item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-11-10', '12') })
    const opening = mov({ businessDate: '2026-11-10', postedAt: at('2026-11-10'), priceMinor: 900 })
    expect(brief(priceTrail(manual, [opening]))[0]).toEqual([null, 900, 'start'])
  })

  it('does not start from a mistyped price that a cancelled receipt left on an issue', () => {
    const manual = item('SCR-01', { priceMinor: 1100, priceSetAt: at('2026-12-01') })
    const moves = [
      bought('bad', '2026-11-01', 10_000),
      mov({
        type: 'صرف',
        businessDate: '2026-11-02',
        postedAt: at('2026-11-02'),
        priceMinor: 10_000,
        source: { kind: 'issue', id: 'b1' },
      }),
      mov({ type: 'تسوية', qty: -5, businessDate: '2026-11-03', reverses: 'bad-L1' }),
      bought('good', '2026-11-03', 1000),
    ]
    expect(brief(priceTrail(manual, moves))).toEqual([
      ['2026-11-03', 1000, 'receipt'],
      ['2026-12-01', 1100, 'manual'],
    ])
  })

  it('keeps the first price after an edit by hand, as the first receipt wrote it down', () => {
    const manual = item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-12-01') })
    const before = pricesBeforeReceipts([receiptDoc({ id: 'r1' })])
    expect(before('r1', 'GONE-01')).toBeNull()
    expect(brief(priceTrail(manual, [bought('r1', '2026-11-05', 12_550)], before))).toEqual([
      [null, 12_000, 'start'],
      ['2026-11-05', 12_550, 'receipt'],
      ['2026-12-01', 1500, 'manual'],
    ])
  })

  it('ends with the price in use, whatever came first', () => {
    const moves = [
      bought('r1', '2026-11-10', 1300, { postedAt: at('2026-11-12') }),
      bought('r2', '2026-11-10', 1400, { postedAt: at('2026-11-11') }),
      bought('r3', '2026-11-12', 1700),
      bought('r3', '2026-11-12', 1800, { id: 'r3-L2' }),
    ]
    for (const own of [
      SCREW,
      item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-11-12', '09') }),
      item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-11-12', '10') }),
      item('SCR-01', { priceMinor: 1500, priceSetAt: at('2026-11-12', '11') }),
    ]) {
      for (const n of [0, 1, 2, 4]) {
        const some = moves.slice(0, n)
        expect(priceTrail(own, some).at(-1)?.priceMinor).toBe(
          pricesInUse([own], some).get('SCR-01'),
        )
      }
    }
  })
})

describe('what changed in a period', () => {
  const changes = (moves: ReturnType<typeof mov>[], from = '2026-11-01') =>
    priceChanges([SCREW, item('SCR-02', { priceMinor: 1000 })], moves, from)

  it('compares the price before it with the last in it, the biggest rise first', () => {
    const rows = changes([
      bought('r0', '2026-10-01', 1100),
      bought('r1', '2026-11-05', 1150),
      bought('r2', '2026-12-05', 1210),
      bought('r3', '2026-12-05', 2000, { itemCode: 'SCR-02' }),
    ])
    expect(rows.map((r) => [r.item.code, r.before, r.now, r.percent, r.times])).toEqual([
      ['SCR-02', 1000, 2000, 100, 1],
      ['SCR-01', 1100, 1210, 10, 2],
    ])
  })

  it('leaves out what came back to its price, and what changed only before', () => {
    expect(changes([bought('r1', '2026-11-05', 1200), bought('r2', '2026-12-05', 1000)])).toEqual(
      [],
    )
    expect(changes([bought('r1', '2026-10-05', 1200)])).toEqual([])
  })
})

it('has no percent from a price of nothing', () => {
  expect(percentChange(0, 100)).toBeNull()
  expect(percentChange(300, 200)).toBe(-33.3)
})

it('goes back months, to the end of a shorter one', () => {
  expect(monthsBefore('2026-12-23', 12)).toBe('2025-12-23')
  expect(monthsBefore('2026-05-31', 3)).toBe('2026-02-28')
  expect(monthsBefore('2026-01-31', 2)).toBe('2025-11-30')
})
