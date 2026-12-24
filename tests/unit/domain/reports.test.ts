import { describe, expect, it } from 'vitest'
import { code128Modules, code128Path } from '../../../src/domain/code128'
import { ean13Modules, ean13Path } from '../../../src/domain/ean13'
import { attentionRows, nextSort, parseSort, sortRows, sortText } from '../../../src/domain/items'
import { effect } from '../../../src/domain/ledger'
import { postedDocuments } from '../../../src/domain/documents'
import {
  demandOf,
  expiryAlerts,
  isMonth,
  monthlyReport,
  previousMonth,
  receivedBatches,
  reorderList,
} from '../../../src/domain/reports'
import { STATUS_LABELS } from '../../../src/domain/types'
import { issueDoc, item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

const at = (day: string): object => ts(Date.parse(`${day}T10:00:00Z`))
const receipt = { kind: 'receipt', id: 'r1' } as const
const issue = { kind: 'issue', id: 'b1' } as const
const move = (over: Parameters<typeof mov>[0]) =>
  mov({ postedAt: at(over?.businessDate ?? '2026-11-10'), ...over })

const report = (
  movements: ReturnType<typeof mov>[],
  items = [item('SCR-01')],
  today = '2026-12-22',
) => monthlyReport({ items, movements, month: '2026-11', today })

describe('the month', () => {
  it('knows a month, and the one before', () => {
    expect(isMonth('2026-11')).toBe(true)
    expect(isMonth('2026-13')).toBe(false)
    expect(previousMonth('2026-12-22')).toBe('2026-11')
    expect(previousMonth('2026-01')).toBe('2025-12')
  })

  it('splits what was there before from what moved, by business date', () => {
    const r = report([
      move({ id: 'a', qty: 10, businessDate: '2026-10-31' }),
      move({ id: 'b', qty: 5, businessDate: '2026-11-01', source: receipt }),
      move({ id: 'c', type: 'صرف', qty: 4, businessDate: '2026-11-30', source: issue }),
      move({ id: 'd', type: 'مرتجع', qty: 1, businessDate: '2026-11-20' }),
      move({ id: 'e', type: 'تسوية', qty: -2, businessDate: '2026-11-21' }),
      move({ id: 'f', type: 'صرف', qty: 3, businessDate: '2026-12-01' }),
    ])
    expect(r.rows[0]).toMatchObject({
      opening: 10,
      received: 5,
      issued: 4,
      returned: 1,
      adjusted: -2,
      cancelledEarlier: 0,
      closing: 10,
    })
    expect(r.until).toBe('2026-11-30')
  })

  it('counts the balances the workbook opened with as opening, whatever their date', () => {
    const opening = move({
      qty: 7,
      businessDate: '2026-11-05',
      note: 'رصيد افتتاحي',
      source: { kind: 'import', id: null, row: 5 },
    })
    expect(report([opening]).rows[0]).toMatchObject({ opening: 7, received: 0, closing: 7 })
  })

  it('a document cancelled in its own month leaves no trace; an older one has its own column', () => {
    const same = report([
      move({ id: 'a', type: 'صرف', qty: 4, businessDate: '2026-11-03', source: issue }),
      move({ id: 'rev-a', type: 'تسوية', qty: 4, businessDate: '2026-11-04', reverses: 'a' }),
    ])
    expect(same.rows[0]).toMatchObject({ issued: 0, adjusted: 0, cancelledEarlier: 0, closing: 0 })
    const older = report([
      move({ id: 'a', type: 'صرف', qty: 4, businessDate: '2026-10-03', source: issue }),
      move({ id: 'rev-a', type: 'تسوية', qty: 4, businessDate: '2026-11-04', reverses: 'a' }),
    ])
    expect(older.rows[0]).toMatchObject({ opening: -4, issued: 0, cancelledEarlier: 4, closing: 0 })
  })

  it('every row adds up, and closes on the ledger’s own balance', () => {
    const types = ['إضافة', 'صرف', 'مرتجع', 'تسوية'] as const
    const moves = Array.from({ length: 80 }, (_, i) =>
      move({
        id: `x${i}`,
        type: types[i % 4],
        itemCode: `SCR-0${1 + (i % 3)}`,
        qty: i % 8 === 3 ? -(1 + (i % 5)) : 1 + (i % 5),
        businessDate: `2026-${i % 2 ? '10' : '11'}-${String(1 + (i % 28)).padStart(2, '0')}`,
      }),
    )
    const r = report(moves, [item('SCR-01'), item('SCR-02'), item('SCR-03')])
    for (const row of r.rows) {
      const ledger = moves
        .filter((m) => m.itemCode === row.item.code)
        .reduce((n, m) => n + effect(m), 0)
      expect(row.closing).toBe(ledger)
      expect(
        row.opening +
          row.received -
          row.issued +
          row.returned +
          row.adjusted +
          row.cancelledEarlier,
      ).toBe(row.closing)
    }
    expect(r.totals.closing).toBe(r.rows.reduce((n, x) => n + x.closing, 0))
  })

  it('values the balance at the price of the month’s end, not at today’s', () => {
    const buy = (id: string, day: string, priceMinor: number) =>
      move({ id, qty: 1, businessDate: day, priceMinor, source: receipt })
    const moves = [buy('a', '2026-11-02', 100), buy('b', '2026-12-02', 900)]
    expect(report(moves).rows[0]).toMatchObject({ priceMinor: 100, valueMinor: 100 })
    // A price set by hand in December does not reach back into November either.
    const manual = item('SCR-01', { priceMinor: 700, priceSetAt: at('2026-12-10') })
    const imported = move({ qty: 2, businessDate: '2026-11-02', priceMinor: 300 })
    expect(report([imported], [manual]).rows[0]?.priceMinor).toBe(300)
    // Nor does what came back from a batch, at the older price it was issued at.
    const back = move({
      type: 'مرتجع',
      qty: 1,
      businessDate: '2026-11-20',
      priceMinor: 200,
      source: { kind: 'manual', id: 'b' },
    })
    expect(report([imported, back], [manual]).rows[0]?.priceMinor).toBe(300)
  })

  it('stops at today in a running month, and counts what was posted after the month ended', () => {
    const running = monthlyReport({
      items: [item('SCR-01')],
      movements: [],
      month: '2026-12',
      today: '2026-12-22',
    })
    expect(running.until).toBe('2026-12-22')
    const late = move({ businessDate: '2026-11-29', postedAt: at('2026-12-03') })
    expect(report([late, move({})]).postedLate).toBe(1)
  })

  it('keeps a stopped item only while it has something to account for', () => {
    const stopped = item('SCR-01', { active: false })
    expect(report([], [stopped]).rows).toHaveLength(0)
    expect(report([move({ qty: 1 })], [stopped]).rows).toHaveLength(1)
  })
})

describe('the reorder list', () => {
  const row = (code: string, balance: number, status: string, reorder = 5) => ({
    item: item(code, { priceMinor: 100 }),
    balance,
    reorder,
    status,
  })

  it('writes a substitute’s pieces on the item that was missing, and skips cancelled issues', () => {
    const demand = demandOf([
      move({ id: 'a', type: 'صرف', qty: 6 }),
      move({
        id: 'b',
        type: 'صرف',
        itemCode: 'SCR-02',
        qty: 3,
        substituteFor: { itemCode: 'SCR-01', qty: 3 },
      }),
      move({ id: 'c', type: 'صرف', qty: 50 }),
      move({ id: 'rev-c', type: 'تسوية', qty: 50, reverses: 'c' }),
    ])
    expect(Object.fromEntries(demand)).toEqual({ 'SCR-01': 9 })
  })

  it('asks for the cover minus the balance, never under the reorder point, emptiest first', () => {
    const list = reorderList(
      [
        row('SCR-03', 3, STATUS_LABELS.REORDER),
        row('SCR-01', -2, STATUS_LABELS.OVERDRAWN),
        row('SCR-02', 0, STATUS_LABELS.OUT),
        row('SCR-04', 40, STATUS_LABELS.AVAILABLE),
      ],
      [move({ type: 'صرف', qty: 12 })],
      4,
      3,
    )
    expect(list.map((r) => [r.item.code, r.suggested])).toEqual([
      ['SCR-01', 11], // 3 a month for 3 months, and the 2 below zero
      ['SCR-02', 5],
      ['SCR-03', 2],
    ])
    expect(list[0]?.valueMinor).toBe(1100)
  })

  it('takes off what is on the way, and leaves out an item it covers', () => {
    const rows = [
      row('SCR-01', 0, STATUS_LABELS.OUT),
      row('SCR-02', 0, STATUS_LABELS.OUT),
      row('SCR-03', 5, STATUS_LABELS.REORDER),
    ]
    const coming = new Map([
      ['SCR-01', 2],
      ['SCR-02', 5],
    ])
    expect(
      reorderList(rows, [], 1, 3, coming).map((r) => [r.item.code, r.onTheWay, r.suggested]),
    ).toEqual([
      ['SCR-01', 2, 3],
      ['SCR-03', 0, 0],
    ])
  })
})

describe('received batches and their expiry', () => {
  const got = (id: string, expiry: string, over = {}) =>
    move({ id, qty: 4, batchNo: id, expiry, source: receipt, ...over })

  it('adds up what was received of a batch, without cancelled receipts', () => {
    const batches = receivedBatches([
      got('A', '2027-01', { id: '1', batchNo: 'A' }),
      got('A', '2027-01', { id: '2', batchNo: 'A', businessDate: '2026-11-20' }),
      got('B', '2026-01'),
      move({ id: 'rev-B', type: 'تسوية', qty: -4, reverses: 'B' }),
      move({ qty: 9 }),
    ])
    expect(batches).toEqual([
      {
        itemCode: 'SCR-01',
        batchNo: 'A',
        expiry: '2027-01',
        received: 8,
        lastReceived: '2026-11-20',
      },
    ])
  })

  it('sorts them into past, 90 and 180 days, at most what is left, and skips an empty item', () => {
    const moves = [got('old', '2026-11'), got('near', '2027-02'), got('far', '2027-05')]
    const all = [...moves, got('fine', '2029-01')]
    const alerts = expiryAlerts([{ item: item('SCR-01'), balance: 3 }], all, '2026-12-22')
    expect(alerts.map((a) => [a.batchNo, a.level, a.atMost])).toEqual([
      ['old', 'expired', 3],
      ['near', 'soon', 3],
      ['far', 'later', 3],
    ])
    expect(expiryAlerts([{ item: item('SCR-01'), balance: 0 }], all, '2026-12-22')).toEqual([])
  })
})

describe('the items table and the home lists', () => {
  const row = (code: string, balance: number, status: string, over = {}) => ({
    item: item(code, { page: Number(code.slice(4)) }),
    balance,
    reorder: 5,
    status,
    pendingSettlement: balance < 0,
    changedSinceSeen: false,
    ...over,
  })
  const rows = [
    row('SCR-01', 9, STATUS_LABELS.AVAILABLE),
    row('SCR-02', 0, STATUS_LABELS.OUT),
    row('SCR-03', -1, STATUS_LABELS.OVERDRAWN),
    row('SCR-04', 2, STATUS_LABELS.REORDER),
    row('SCR-05', 8, STATUS_LABELS.AVAILABLE, { changedSinceSeen: true }),
  ]
  const codes = (list: readonly { item: { code: string } }[]) => list.map((r) => r.item.code)

  it('a heading sorts up, then down, then goes back to the page order', () => {
    const up = nextSort(null, 'balance')
    expect(up).toEqual({ key: 'balance', down: false })
    const down = nextSort(up, 'balance')
    expect(down).toEqual({ key: 'balance', down: true })
    expect(nextSort(down, 'balance')).toBeNull()
    expect(parseSort(sortText({ key: 'balance', down: true }))).toEqual(down)
    expect(parseSort('nonsense')).toBeNull()
    expect(codes(sortRows(rows, down))[0]).toBe('SCR-01')
    expect(codes(sortRows(rows, { key: 'status', down: false }))[0]).toBe('SCR-03')
    expect(codes(sortRows(rows, null))).toEqual(codes(rows))
  })

  it('puts what is below zero first, then out, then low, then changed', () => {
    expect(codes(attentionRows(rows))).toEqual(['SCR-03', 'SCR-02', 'SCR-04', 'SCR-05'])
  })

  it('lists posted documents, last first, without drafts', () => {
    const docs = postedDocuments(
      [
        receiptDoc({ id: 'r', postedAt: at('2026-12-01') }),
        receiptDoc({ id: 'd', status: 'draft' }),
      ],
      [issueDoc({ id: 'b', status: 'cancelled', postedAt: at('2026-12-02') })],
    )
    expect(docs.map((d) => [d.link, d.cancelled])).toEqual([
      ['/issue/b', true],
      ['/receive/r', false],
    ])
  })
})

describe('Code 128 bars', () => {
  it('starts, checks and stops the way the standard says', () => {
    // "PJJ123C" is the usual worked example: its check value is 54 from start A, so 55 from B.
    const modules = code128Modules('PJJ123C') ?? ''
    expect(modules).toHaveLength(11 * 9 + 13)
    expect(modules.startsWith('11010010000')).toBe(true)
    expect(modules.slice(-24)).toBe('111010001101100011101011')
    expect(code128Path('NAL-01', 10)).toMatchObject({ modules: 101 })
    expect(code128Modules('مسمار')).toBeNull()
    expect(code128Modules('')).toBeNull()
  })
})

describe('EAN-13 bars', () => {
  it('draws the known pattern of a valid code, and nothing for a bad one', () => {
    expect(ean13Modules('5901234123457')).toBe(
      '10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101',
    )
    expect(ean13Modules('5901234123458')).toBeNull()
    expect(ean13Path('123', 10)).toBeNull()
    expect(ean13Path('5901234123457', 10)).toMatch(/^M0 0h1v10h-1z/)
  })
})
