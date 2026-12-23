import { describe, expect, it } from 'vitest'
import {
  daysBetween,
  MAX_ORDER_QTY,
  onTheWay,
  orderFor,
  orderSchema,
  type Order,
} from '../../../src/domain/orders'
import { mov } from '../../helpers/exportFixtures'

const order = (over: Partial<Order> = {}): Order => ({
  itemCode: 'SCR-01',
  qty: 10,
  orderedOn: '2026-11-10',
  known: [],
  ...over,
})
const received = (id: string, over: Parameters<typeof mov>[0] = {}) =>
  mov({
    id: `${id}-L1`,
    qty: 4,
    businessDate: '2026-11-12',
    supplier: 'النيل',
    docNumber: id,
    source: { kind: 'receipt', id },
    ...over,
  })
const cancelled = (id: string, day: string, qty = 4) =>
  mov({
    id: `rev-${id}-L1`,
    type: 'تسوية',
    qty: -qty,
    businessDate: day,
    reverses: `${id}-L1`,
    source: { kind: 'receipt', id },
  })
type Moves = Parameters<typeof onTheWay>[1]
const left = (o: Order, moves: Moves): number => onTheWay([o], moves)[0]?.left ?? 0

describe('what is on the way', () => {
  it('is what was ordered minus what was received for it', () => {
    expect(onTheWay([order()], [received('r1'), received('r2', { qty: 1 })])).toEqual([
      { itemCode: 'SCR-01', ordered: 10, arrived: 5, left: 5, orderedOn: '2026-11-10' },
    ])
  })

  it('is nothing once it all came, or more than was asked for', () => {
    expect(onTheWay([order()], [received('r1', { qty: 10 })])).toEqual([])
    expect(onTheWay([order()], [received('r1', { qty: 12 })])).toEqual([])
  })

  it.each([
    ['of another item', { itemCode: 'SCR-02' }],
    ['dated before the order', { businessDate: '2026-11-09' }],
    ['that is an issue', { type: 'صرف' as const, source: { kind: 'issue' as const, id: 'b1' } }],
    ['that was added by hand', { source: { kind: 'manual' as const, id: null } }],
  ])('does not count a movement %s', (_name, over) => {
    expect(left(order(), [received('r1', over)])).toBe(10)
  })

  it('does not count a receipt that was there when the order was written down', () => {
    expect(left(order({ known: ['r1'] }), [received('r1'), received('r2')])).toBe(6)
  })

  it('comes back when the receipt is cancelled, and goes again with its corrected copy', () => {
    const undone = [received('r1'), cancelled('r1', '2026-11-20')]
    expect(left(order(), undone)).toBe(10)
    const copy = received('r1b', { docNumber: 'r1', businessDate: '2026-11-20' })
    expect(left(order(), [...undone, copy])).toBe(6)
  })

  it.each([
    ['dated before it', order(), '2026-11-01'],
    ['known to it', order({ known: ['r1'] }), '2026-11-11'],
  ])('is untouched by the corrected copy of a receipt %s', (_name, o, day) => {
    const moves = [
      received('r1', { businessDate: day }),
      cancelled('r1', '2026-11-20'),
      received('r1b', { docNumber: 'r1', businessDate: '2026-11-20' }),
    ]
    expect(left(o, moves)).toBe(10)
    // And an order written again after the copy still leaves it out.
    const again = orderFor({ itemCode: 'SCR-01', left: 10, orderedOn: '2026-11-10' }, [o], moves)
    expect(left(again, moves)).toBe(10)
  })

  it('is untouched by an older receipt posted again because it named the wrong item', () => {
    const moves = [
      received('r1', { itemCode: 'SCR-02', businessDate: '2026-11-09' }),
      { ...cancelled('r1', '2026-11-12'), itemCode: 'SCR-02' },
      received('r1b', { docNumber: 'r1', supplier: 'النيل للتوريدات' }),
    ]
    expect(left(order(), moves)).toBe(10)
  })

  it('counts a new delivery that has the number of one cancelled before the order', () => {
    const moves = [
      received('r1', { businessDate: '2026-01-05' }),
      cancelled('r1', '2026-01-06'),
      received('r9', { docNumber: 'r1' }),
    ]
    expect(left(order(), moves)).toBe(6)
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

describe('writing down what is still to come', () => {
  const say = (n: number, orderedOn: string, orders: Order[], moves: Moves): Order =>
    orderFor({ itemCode: 'SCR-01', left: n, orderedOn }, orders, moves)

  it('leaves out the receipts there already, and counts one this device had not heard of', () => {
    const o = say(
      10,
      '2026-11-10',
      [],
      [received('r1'), received('r0', { businessDate: '2026-11-01' })],
    )
    expect(o).toEqual(order({ known: ['r1'] }))
    expect(left(o, [received('r1'), received('r2')])).toBe(6)
  })

  it('knows a receipt of another item, which may be corrected to name this one', () => {
    const wrong = received('r1', { itemCode: 'SCR-02', businessDate: '2026-11-10' })
    const o = say(10, '2026-11-10', [], [wrong])
    const moves = [
      wrong,
      { ...cancelled('r1', '2026-11-12'), itemCode: 'SCR-02' },
      received('r1b', { docNumber: 'r1' }),
    ]
    expect(left(o, moves)).toBe(10)
    const again = say(8, '2026-11-10', [o], moves)
    expect(left(again, moves)).toBe(8)
    expect(again.known).toContain('r1')
  })

  it('keeps what arrived when it is corrected, so a cancel still puts it back', () => {
    const o = say(6, '2026-11-10', [order()], [received('r1')])
    expect(o).toEqual(order())
    const undone = [received('r1'), cancelled('r1', '2026-11-20')]
    expect(left(o, undone)).toBe(10)
    const edited = say(12, '2026-11-10', [o], undone)
    const copy = received('r1b', { docNumber: 'r1', businessDate: '2026-11-20' })
    expect(left(edited, [...undone, copy])).toBe(8)
  })

  it('says the same number after the day is moved either way', () => {
    const moves = [received('r0', { businessDate: '2026-11-05' }), received('r1')]
    for (const day of ['2026-11-01', '2026-11-12', '2026-11-15']) {
      expect(left(say(6, day, [order()], moves), moves)).toBe(6)
    }
  })

  it('shows the number typed when the day is moved past a receipt that was corrected', () => {
    const moves = [
      received('r1'),
      cancelled('r1', '2026-11-16'),
      received('r1b', { docNumber: 'r1', qty: 3, businessDate: '2026-11-16' }),
    ]
    expect(left(order(), moves)).toBe(7)
    expect(left(say(6, '2026-11-15', [order()], moves), moves)).toBe(6)
  })

  it('starts afresh once the last order came whole', () => {
    const moves = [received('r1', { qty: 12 })]
    const o = say(5, '2026-11-12', [order()], moves)
    expect(o).toEqual(order({ qty: 5, orderedOn: '2026-11-12', known: ['r1'] }))
    expect(left(o, moves)).toBe(5)
  })

  it('never asks for more than the rules take', () => {
    expect(say(MAX_ORDER_QTY, '2026-11-10', [order()], [received('r1')]).qty).toBe(MAX_ORDER_QTY)
  })
})

it('refuses an order without a whole quantity, a day or its known receipts', () => {
  expect(orderSchema.safeParse(order()).success).toBe(true)
  for (const bad of [{ qty: 0 }, { qty: 1.5 }, { orderedOn: '10/11/2026' }, { known: null }]) {
    expect(orderSchema.safeParse({ ...order(), ...bad }).success).toBe(false)
  }
})

it('counts whole days across a clock change', () => {
  expect(daysBetween('2026-10-29', '2026-11-02')).toBe(4)
  expect(daysBetween('2026-11-02', '2026-11-02')).toBe(0)
})
