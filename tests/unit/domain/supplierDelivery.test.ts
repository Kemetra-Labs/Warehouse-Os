import { describe, expect, it } from 'vitest'
import { companyPrices } from '../../../src/domain/prices'
import { pastOrderSchema, putAway, replacedOrders, type Order } from '../../../src/domain/orders'
import {
  companyDeliveries,
  deliveriesOf,
  usualDays,
  usualDaysByCompany,
  type DeliveryInput,
} from '../../../src/domain/supplierDelivery'
import { supplierKey } from '../../../src/domain/supplierStatement'
import { mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const TODAY = '2026-12-22'
const order = (over: Partial<Order> = {}): Order => ({
  itemCode: 'SCR-01',
  qty: 10,
  orderedOn: '2026-11-10',
  known: [],
  ...over,
})
const came = (id: string, day: string, qty = 10, over: Parameters<typeof mov>[0] = {}) =>
  mov({
    id: `${id}-L1`,
    qty,
    businessDate: day,
    supplier: 'النيل',
    docNumber: id,
    source: { kind: 'receipt', id },
    ...over,
  })
const cancelled = (id: string, day: string) =>
  mov({
    type: 'تسوية',
    qty: -10,
    businessDate: day,
    reverses: `${id}-L1`,
    source: { kind: 'receipt', id },
  })
const input = (over: Partial<DeliveryInput> = {}): DeliveryInput => ({
  items: [
    { code: 'SCR-01', supplier: 'النيل' },
    { code: 'SCR-02', supplier: 'الأمل' },
  ],
  orders: [],
  past: [],
  movements: [],
  from: '2026-01-01',
  ...over,
})
const days = (over: Partial<DeliveryInput>) =>
  deliveriesOf(input(over)).arrived.map((a) => [a.company, a.days])

describe('how long a company takes', () => {
  it('is the days until the last piece of an order that came whole', () => {
    const movements = [came('r1', '2026-11-15', 4), came('r2', '2026-11-22', 6)]
    expect(days({ orders: [order()], movements })).toEqual([['النيل', 12]])
    // What came after it was whole is of nothing here.
    expect(
      days({ orders: [order()], movements: [...movements, came('r3', '2026-12-01')] }),
    ).toEqual([['النيل', 12]])
  })

  it('times each company by its own last piece, whoever the item names', () => {
    const movements = [
      came('r1', '2026-11-12', 4, { supplier: 'الأمل' }),
      came('r2', '2026-11-20', 6),
    ]
    expect(days({ orders: [order()], movements })).toEqual([
      ['الأمل', 2],
      ['النيل', 10],
    ])
  })

  it('leaves an order that is not whole as waiting for the item’s company', () => {
    const { arrived, waiting } = deliveriesOf(
      input({ orders: [order()], movements: [came('r1', '2026-11-15', 4)] }),
    )
    expect(arrived).toEqual([])
    expect(waiting).toEqual([
      { company: 'النيل', itemCode: 'SCR-01', orderedOn: '2026-11-10', left: 6 },
    ])
  })

  it('keeps the days of an order put away, beside the one that took its place', () => {
    const old = putAway(order(), '2026-12-01', false)
    const next = order({ orderedOn: '2026-12-01', known: [] })
    const movements = [came('r1', '2026-11-15'), came('r2', '2026-12-08')]
    expect(days({ orders: [next], past: [old], movements })).toEqual([
      ['النيل', 7],
      ['النيل', 5],
    ])
  })

  it('does not fill an order put away with a later receipt when its own is cancelled', () => {
    const old = putAway(order(), '2026-12-01', false)
    const movements = [
      came('r1', '2026-11-15'),
      cancelled('r1', '2026-12-05'),
      came('r2', '2026-12-08'),
    ]
    expect(deliveriesOf(input({ past: [old], movements }))).toEqual({
      arrived: [],
      waiting: [],
      gaveUp: [],
    })
    // Its corrected copy keeps the day it came.
    const copy = came('r1b', '2026-11-15', 10, { docNumber: 'r1' })
    expect(days({ past: [old], movements: [...movements, copy] })).toEqual([['النيل', 5]])
  })

  it('counts what the company will not bring', () => {
    const old = putAway(order(), '2026-12-01', true)
    const { gaveUp, waiting } = deliveriesOf(
      input({ past: [old], movements: [came('r1', '2026-11-15', 7)] }),
    )
    expect(gaveUp).toMatchObject([{ company: 'النيل', left: 3 }])
    expect(waiting).toEqual([])
  })

  it('gives a replacement of the closing day to the order it was asked in', () => {
    const old = putAway(order({ orderedOn: '2026-11-01' }), '2026-12-01', true)
    const next = order({ orderedOn: '2026-12-01' })
    const movements = [came('r1', '2026-12-01', 10, { supplier: 'الأمل' })]
    const both = deliveriesOf(input({ orders: [next], past: [old], movements }))
    expect(both.arrived.map((a) => [a.company, a.days])).toEqual([['الأمل', 0]])
    expect(both.gaveUp).toMatchObject([{ company: 'النيل', left: 10 }])
    // What came that day before the new order was written is the old one's.
    const known = { ...next, known: ['r1'] }
    expect(days({ orders: [known], past: [old], movements })).toEqual([['الأمل', 30]])
  })

  it('looks at the orders of the period, and at one kept twice once', () => {
    const movements = [came('r1', '2026-11-15')]
    expect(days({ orders: [order()], movements, from: '2026-11-11' })).toEqual([])
    const twice = putAway(order(), TODAY, false)
    expect(days({ orders: [order()], past: [twice], movements })).toHaveLength(1)
  })

  it('calls usual what at least half came within', () => {
    const of = (...n: number[]) => usualDays(n.map((d) => ({ days: d })))
    expect(of()).toBeNull()
    expect(of(4)).toBe(4)
    expect(of(30, 3)).toBe(30)
    expect(of(5, 60, 3)).toBe(5)
  })

  it('takes two spellings for one company', () => {
    const row = { itemCode: 'SCR-01', orderedOn: '2026-11-10' }
    const usual = usualDaysByCompany([
      { ...row, company: 'شركة الأمل', days: 3 },
      { ...row, company: 'شركه الامل', days: 9 },
      { ...row, company: 'شركة الأمل', days: 5 },
    ])
    expect([...usual]).toEqual([[supplierKey('شركة الأمل'), 5]])
  })
})

describe('the company report', () => {
  it('puts the days beside the shortage of the invoices', () => {
    const rows = companyDeliveries({
      ...input({
        orders: [order(), order({ itemCode: 'SCR-02', orderedOn: '2026-12-12' })],
        movements: [came('r1', '2026-11-15', 10, { supplier: 'شركة النيل' })],
      }),
      receipts: [receiptDoc({ supplier: 'شركة النيل', businessDate: '2026-11-15' })],
      today: TODAY,
    })
    expect(rows).toEqual([
      {
        key: supplierKey('الأمل'),
        name: 'الأمل',
        arrived: 0,
        usualDays: null,
        slowestDays: null,
        waiting: 1,
        waitedDays: 10,
        gaveUp: 0,
        gaveUpPieces: 0,
        invoiced: 0,
        short: 0,
        shortPercent: null,
      },
      {
        key: supplierKey('شركة النيل'),
        name: 'شركة النيل',
        arrived: 1,
        usualDays: 5,
        slowestDays: 5,
        waiting: 0,
        waitedDays: null,
        gaveUp: 0,
        gaveUpPieces: 0,
        invoiced: 14,
        short: 2,
        shortPercent: 14.3,
      },
    ])
  })

  it('names what no company is written on', () => {
    const rows = companyDeliveries({
      ...input({ items: [], orders: [order()] }),
      receipts: [],
      today: TODAY,
    })
    expect(rows.map((r) => r.name)).toEqual(['من غير شركة'])
  })
})

describe('an order put away', () => {
  it('is the one that came whole, never one still open or of another item', () => {
    const orders = [order(), order({ itemCode: 'SCR-02' }), order({ itemCode: 'SCR-03' })]
    const movements = [
      came('r1', '2026-11-15'),
      came('r2', '2026-11-15', 4, { itemCode: 'SCR-02' }),
      came('r3', '2026-11-15', 10, { itemCode: 'SCR-03' }),
    ]
    const next = [{ itemCode: 'SCR-01' }, { itemCode: 'SCR-02' }]
    const [only, ...rest] = replacedOrders(next, orders, movements, TODAY)
    expect(rest).toEqual([])
    expect(only).toEqual({
      ...order(),
      id: 'SCR-01_2026-11-10',
      closedOn: TODAY,
      gaveUp: false,
    })
    expect(pastOrderSchema.safeParse(only).success).toBe(true)
  })
})

describe('what each company asks', () => {
  const price = (id: string, supplier: string | null, priceMinor: number, day: string, ms = 1) =>
    came(id, day, 1, { supplier, priceMinor, postedAt: ts(ms) })
  const of = (...movements: ReturnType<typeof mov>[]) =>
    companyPrices(movements)
      .get('SCR-01')
      ?.map((p) => [p.name, p.priceMinor, p.day])

  it('is its last price, the cheapest first', () => {
    expect(
      of(
        price('r1', 'النيل', 100, '2026-10-01'),
        price('r3', 'النيل', 120, '2026-11-01'),
        price('r2', 'الأمل', 110, '2026-09-01'),
        price('r4', 'النيل ', 90, '2026-10-05', 9),
      ),
    ).toEqual([
      ['الأمل', 110, '2026-09-01'],
      ['النيل', 120, '2026-11-01'],
    ])
  })

  it('takes the later of two on one day, and the first line of one receipt', () => {
    expect(
      of(
        price('r1', 'النيل', 100, '2026-10-01', 5),
        price('r2', 'النيل', 130, '2026-10-01', 7),
        price('r2b', 'النيل', 140, '2026-10-01', 7),
        price('r3', 'النيل', 150, '2026-10-01', 6),
      ),
    ).toEqual([['النيل', 130, '2026-10-01']])
  })

  it('leaves out what tells no company’s price', () => {
    expect(
      of(
        price('r1', 'النيل', 100, '2026-10-01'),
        cancelled('r1', '2026-10-02'),
        price('r2', null, 100, '2026-10-01'),
        price('r3', 'الأمل', 0, '2026-10-01'),
        came('w1', '2026-10-01', 1, { source: { kind: 'import', id: null, row: 5 } }),
        came('i1', '2026-10-01', 1, { type: 'صرف' }),
      ),
    ).toBeUndefined()
  })
})
