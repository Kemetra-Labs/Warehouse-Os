import { describe, expect, it } from 'vitest'
import { negativeTrail } from '../../../src/domain/negative'
import { issueDoc, mov, receiptDoc } from '../../helpers/exportFixtures'

type Row = ReturnType<typeof mov>
const out = (id: string, businessDate: string, qty: number, over: Partial<Row> = {}): Row =>
  mov({
    id: `${id}-L1`,
    type: 'صرف',
    businessDate,
    qty,
    reference: 'كريم',
    source: { kind: 'issue', id },
    ...over,
  })
const batch = (id: string, number: number, businessDate: string) =>
  issueDoc({ id, number, businessDate, rep: 'كريم' })
const trail = (over: Partial<Parameters<typeof negativeTrail>[0]>) =>
  negativeTrail({ itemCode: 'SCR-01', movements: [], receipts: [], issueBatches: [], ...over })

describe('negativeTrail', () => {
  it('names the movement that took it below zero where it still is, not an earlier dip', () => {
    const movements = [
      mov({ businessDate: '2026-01-01', qty: 2 }),
      out('a', '2026-02-01', 3),
      mov({ businessDate: '2026-03-01', qty: 4 }),
      out('b', '2026-04-01', 5, { reason: 'مستعجل' }),
      out('c', '2026-05-01', 1),
      out('x', '2026-03-05', 90, { itemCode: 'SCR-02' }),
    ]
    expect(trail({ movements }).crossed).toEqual({
      day: '2026-04-01',
      qty: 5,
      label: 'كريم',
      link: '/issue/b',
      reason: 'مستعجل',
    })
  })

  it('names the first movement when there was never any stock, and nothing when it is not below', () => {
    expect(trail({ movements: [out('a', '2026-02-01', 1)] }).crossed?.day).toBe('2026-02-01')
    expect(trail({ movements: [mov()] }).crossed).toBeNull()
    expect(trail({}).crossed).toBeNull()
  })

  it('names a cancelled receipt that took the stock away', () => {
    const came = mov({ businessDate: '2026-01-01', qty: 5, source: { kind: 'receipt', id: 'r' } })
    const undo = mov({
      type: 'تسوية',
      qty: -5,
      businessDate: '2026-03-01',
      reverses: came.id,
      reason: 'غلط',
      source: { kind: 'receipt', id: 'r' },
    })
    const { crossed } = trail({ movements: [came, out('a', '2026-02-01', 2), undo] })
    expect(crossed).toMatchObject({ qty: 5, link: '/receive/r', reason: null })
  })

  it('finds the receipts not posted yet that hold the item', () => {
    const line = receiptDoc().lines[0]!
    const draft = receiptDoc({
      id: 'd',
      status: 'draft',
      lines: [line, { ...line, n: 2, countedQty: 0, invoicedQty: 3 }],
    })
    const other = receiptDoc({
      id: 'o',
      status: 'draft',
      lines: [{ ...line, itemCode: 'SCR-02' }],
    })
    expect(trail({ receipts: [receiptDoc(), other, draft] }).deliveries).toEqual([
      { id: 'd', supplier: 'شركة الأمل', day: '2026-10-12', qty: 11 },
    ])
  })

  it('lists the latest batches that still have it out, newest first', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const issueBatches = ids.map((id, i) => batch(id, i + 1, `2026-0${i + 1}-01`))
    const movements = ids.map((id, i) => out(id, `2026-0${i + 1}-01`, 2))
    const back = mov({
      id: 'ret-g-L1-0-2',
      type: 'مرتجع',
      qty: 2,
      source: { kind: 'manual', id: 'g' },
    })
    const cancelled = { ...batch('h', 8, '2026-09-01'), status: 'cancelled' as const }
    const found = trail({
      movements: [...movements, back, out('h', '2026-09-01', 2)],
      issueBatches: [...issueBatches, cancelled],
    }).batches
    expect(found.map((b) => b.id)).toEqual(['f', 'e', 'd', 'c', 'b'])
    expect(found[0]).toEqual({ id: 'f', number: 6, rep: 'كريم', day: '2026-06-01', qty: 2 })
  })
})
