import { describe, expect, it } from 'vitest'
import { daysBetween, onTheWay, orderSchema, type Order } from '../../../src/domain/orders'
import { mov, ts } from '../../helpers/exportFixtures'

const at = (iso: string): object => ts(Date.parse(iso))
const order = (over: Partial<Order> = {}): Order => ({
  itemCode: 'SCR-01',
  qty: 10,
  orderedOn: '2026-11-10',
  savedAt: at('2026-11-10T09:00:00Z'),
  ...over,
})
const received = (over: Parameters<typeof mov>[0] = {}) =>
  mov({
    qty: 4,
    businessDate: '2026-11-12',
    postedAt: at('2026-11-12T10:00:00Z'),
    source: { kind: 'receipt', id: 'r1' },
    ...over,
  })

describe('what is on the way', () => {
  it('is what was ordered minus what was received after it', () => {
    expect(onTheWay([order()], [received(), received({ qty: 1 })])).toEqual([
      { itemCode: 'SCR-01', ordered: 10, arrived: 5, left: 5, orderedOn: '2026-11-10' },
    ])
  })

  it('is nothing once it all came, or more than was asked for', () => {
    expect(onTheWay([order()], [received({ qty: 10 })])).toEqual([])
    expect(onTheWay([order()], [received({ qty: 12 })])).toEqual([])
  })

  it.each([
    ['of another item', { itemCode: 'SCR-02' }],
    ['dated before the order', { businessDate: '2026-11-09' }],
    ['posted before the order was written down', { postedAt: at('2026-11-10T08:00:00Z') }],
    ['that is an issue', { type: 'صرف' as const, source: { kind: 'issue' as const, id: 'b1' } }],
    ['that was added by hand', { source: { kind: 'manual' as const, id: null } }],
  ])('does not count a movement %s', (_name, over) => {
    expect(onTheWay([order()], [received(over)])[0]?.left).toBe(10)
  })

  it('comes back when the receipt is cancelled', () => {
    const undo = mov({
      type: 'تسوية',
      qty: -4,
      reverses: 'x',
      source: { kind: 'receipt', id: 'r1' },
    })
    expect(onTheWay([order()], [received({ id: 'x' }), undo])[0]?.left).toBe(10)
  })

  it('lists the oldest order first', () => {
    const list = onTheWay(
      [
        order(),
        order({ itemCode: 'SCR-03', orderedOn: '2026-10-01' }),
        order({ itemCode: 'SCR-02', orderedOn: '2026-10-01' }),
      ],
      [],
    )
    expect(list.map((o) => o.itemCode)).toEqual(['SCR-02', 'SCR-03', 'SCR-01'])
  })
})

it('refuses an order without a whole quantity, a day or a time', () => {
  expect(orderSchema.safeParse(order()).success).toBe(true)
  for (const bad of [{ qty: 0 }, { qty: 1.5 }, { orderedOn: '10/11/2026' }, { savedAt: null }]) {
    expect(orderSchema.safeParse({ ...order(), ...bad }).success).toBe(false)
  }
})

it('counts whole days across a clock change', () => {
  expect(daysBetween('2026-10-29', '2026-11-02')).toBe(4)
  expect(daysBetween('2026-11-02', '2026-11-02')).toBe(0)
})
