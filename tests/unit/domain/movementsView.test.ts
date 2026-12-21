import { describe, expect, it } from 'vitest'
import {
  activeFilterCount,
  activePreset,
  buildMovementViews,
  compareNewestFirst,
  EMPTY_QUERY,
  filterMovementViews,
  isEmptyQuery,
  matchesItem,
  movementTotals,
  paramsFromQuery,
  presetRange,
  queryFromParams,
  toggle,
  type MovementsQuery,
  type ViewContext,
  type ViewMovement,
} from '../../../src/domain/movementsView'
import { MOVEMENT_TYPES } from '../../../src/domain/types'

const millisOf = (t: unknown): number => (t as { ms?: number } | null)?.ms ?? 0

let seq = 0
function move(over: Partial<ViewMovement> & Pick<ViewMovement, 'type' | 'qty'>): ViewMovement {
  seq += 1
  return {
    id: `m${seq}`,
    itemCode: 'SCR-01',
    businessDate: '2026-09-01',
    postedAt: { ms: seq },
    priceMinor: 1000,
    batchNo: null,
    expiry: null,
    docNumber: null,
    reference: null,
    note: null,
    supplier: null,
    source: { kind: 'manual', id: null },
    substituteFor: null,
    reverses: null,
    reason: null,
    deviceId: 'd',
    createdBy: 'u',
    ...over,
  }
}

const CTX: ViewContext = {
  items: [
    { code: 'SCR-01', nameAr: 'مسمار عظم قشري', nameEn: 'Cortical screw' },
    { code: 'PLA-28', nameAr: 'شريحة ساق' },
  ],
  receipts: [
    { id: 'r1', deliveryNo: '19808953', status: 'posted', cancelReason: null },
    { id: 'r2', deliveryNo: '555', status: 'cancelled', cancelReason: 'فاتورة غلط' },
  ],
  issueBatches: [{ id: 'b1', number: 7, status: 'posted', cancelReason: null }],
  millisOf,
}

const query = (over: Partial<MovementsQuery>): MovementsQuery => ({ ...EMPTY_QUERY, ...over })

describe('buildMovementViews', () => {
  it('sorts newest first by business date, then posting time, then id', () => {
    const views = buildMovementViews(
      [
        move({ id: 'a', type: MOVEMENT_TYPES.ADD, qty: 1, businessDate: '2026-09-01' }),
        move({ id: 'b', type: MOVEMENT_TYPES.ADD, qty: 1, businessDate: '2026-09-03' }),
        move({ id: 'c', type: MOVEMENT_TYPES.ADD, qty: 1, businessDate: '2026-09-02' }),
        move({ id: 'd', type: MOVEMENT_TYPES.ADD, qty: 1, businessDate: '2026-09-03' }),
        move({
          id: 'e',
          type: MOVEMENT_TYPES.ADD,
          qty: 1,
          businessDate: '2026-09-03',
          postedAt: { ms: 1 },
        }),
        move({
          id: 'f',
          type: MOVEMENT_TYPES.ADD,
          qty: 1,
          businessDate: '2026-09-03',
          postedAt: { ms: 1 },
        }),
      ],
      CTX,
    )
    expect(views.map((v) => v.id)).toEqual(['d', 'b', 'f', 'e', 'c', 'a'])
  })

  it('puts a post the server has not stamped yet first in its day', () => {
    const views = buildMovementViews(
      [
        move({ id: 'old', type: MOVEMENT_TYPES.ADD, qty: 1, postedAt: { ms: 999 } }),
        move({ id: 'new', type: MOVEMENT_TYPES.ADD, qty: 1, postedAt: {} }),
      ],
      CTX,
    )
    expect(views.map((v) => v.id)).toEqual(['new', 'old'])
  })

  it('signs the quantity, names the item and values the movement', () => {
    const [issue] = buildMovementViews(
      [move({ type: MOVEMENT_TYPES.ISSUE, qty: 3, priceMinor: 2500 })],
      CTX,
    )
    expect(issue?.effect).toBe(-3)
    expect(issue?.valueMinor).toBe(-7500)
    expect(issue?.itemName).toBe('مسمار عظم قشري')
    const [unknown] = buildMovementViews(
      [move({ type: MOVEMENT_TYPES.RETURN, qty: 2, itemCode: 'XXX-01' })],
      CTX,
    )
    expect(unknown?.effect).toBe(2)
    expect(unknown?.itemName).toBe('XXX-01')
  })

  it('names the document and links to it', () => {
    const views = buildMovementViews(
      [
        move({ id: 'rc', type: MOVEMENT_TYPES.ADD, qty: 1, source: { kind: 'receipt', id: 'r1' } }),
        move({
          id: 'rx',
          type: MOVEMENT_TYPES.ADD,
          qty: 1,
          docNumber: '42',
          source: { kind: 'receipt', id: 'gone' },
        }),
        move({ id: 'rn', type: MOVEMENT_TYPES.ADD, qty: 1, source: { kind: 'receipt', id: null } }),
        move({ id: 'is', type: MOVEMENT_TYPES.ISSUE, qty: 1, source: { kind: 'issue', id: 'b1' } }),
        move({
          id: 'iz',
          type: MOVEMENT_TYPES.ISSUE,
          qty: 1,
          reference: 'دفعة 9',
          source: { kind: 'issue', id: 'gone' },
        }),
        move({ id: 'in', type: MOVEMENT_TYPES.ISSUE, qty: 1, source: { kind: 'issue', id: null } }),
        move({
          id: 'mn',
          type: MOVEMENT_TYPES.ADJUST,
          qty: -1,
          reason: 'كسر',
          source: { kind: 'manual', id: null },
        }),
        move({
          id: 'mx',
          type: MOVEMENT_TYPES.RETURN,
          qty: 1,
          source: { kind: 'manual', id: null },
        }),
        move({
          id: 'im',
          type: MOVEMENT_TYPES.ADD,
          qty: 1,
          itemCode: 'PLA-28',
          docNumber: '12',
          source: { kind: 'import', id: null, row: 4 },
        }),
      ],
      CTX,
    )
    const by = new Map(views.map((v) => [v.id, v]))
    expect([by.get('rc')?.docLabel, by.get('rc')?.link]).toEqual(['إذن 19808953', '/receive/r1'])
    expect(by.get('rx')?.docLabel).toBe('إذن 42')
    expect([by.get('rn')?.docLabel, by.get('rn')?.link]).toEqual(['إذن استلام', '/items/SCR-01'])
    expect([by.get('is')?.docLabel, by.get('is')?.link]).toEqual(['دفعة 7', '/issue/b1'])
    expect(by.get('iz')?.docLabel).toBe('دفعة 9')
    expect([by.get('in')?.docLabel, by.get('in')?.link]).toEqual(['دفعة صرف', '/items/SCR-01'])
    expect([by.get('mn')?.docLabel, by.get('mn')?.link]).toEqual(['كسر', '/items/SCR-01'])
    expect(by.get('mx')?.docLabel).toBe('حركة يدوية')
    expect([by.get('im')?.docLabel, by.get('im')?.link]).toEqual([
      'من ملف الإكسيل · 12',
      '/items/PLA-28',
    ])
    expect(by.get('im')?.source).toBe('import')
  })

  it('links a reversal to its original both ways, with the reason', () => {
    const views = buildMovementViews(
      [
        move({
          id: 'r2-L1',
          type: MOVEMENT_TYPES.ADD,
          qty: 5,
          businessDate: '2026-09-01',
          source: { kind: 'receipt', id: 'r2' },
        }),
        move({
          id: 'rev-r2-L1',
          type: MOVEMENT_TYPES.ADJUST,
          qty: -5,
          businessDate: '2026-09-04',
          reverses: 'r2-L1',
          reason: 'فاتورة غلط',
          source: { kind: 'receipt', id: 'r2' },
        }),
      ],
      CTX,
    )
    const [reversal, original] = views
    expect(reversal?.id).toBe('rev-r2-L1')
    expect(reversal?.reverses).toEqual({
      id: 'r2-L1',
      type: MOVEMENT_TYPES.ADD,
      effect: 5,
      businessDate: '2026-09-01',
      docLabel: 'إذن 555',
    })
    expect(reversal?.reversedBy).toBeNull()
    expect(original?.reversedBy).toEqual({ id: 'rev-r2-L1', reason: 'فاتورة غلط' })
    expect(original?.reverses).toBeNull()
    // Both belong to the cancelled receipt: both dimmed, neither hidden.
    expect(views.map((v) => v.docCancelled)).toEqual([true, true])
  })

  it('falls back to the document reason, and tolerates a missing original', () => {
    const views = buildMovementViews(
      [
        move({ id: 'o', type: MOVEMENT_TYPES.ADD, qty: 1, source: { kind: 'receipt', id: 'r2' } }),
        move({
          id: 'rev-o',
          type: MOVEMENT_TYPES.ADJUST,
          qty: -1,
          reverses: 'o',
          source: { kind: 'receipt', id: 'r2' },
        }),
        move({ id: 'rev-x', type: MOVEMENT_TYPES.ADJUST, qty: 1, reverses: 'x' }),
      ],
      CTX,
    )
    const by = new Map(views.map((v) => [v.id, v]))
    expect(by.get('o')?.reversedBy?.reason).toBe('فاتورة غلط')
    expect(by.get('rev-x')?.reverses).toEqual({
      id: 'x',
      type: null,
      effect: null,
      businessDate: null,
      docLabel: null,
    })
    expect(by.get('rev-x')?.docCancelled).toBe(false)
  })
})

describe('compareNewestFirst', () => {
  it('is zero for the same row', () => {
    const v = { businessDate: '2026-01-01', postedMs: 1, id: 'a' }
    expect(compareNewestFirst(v, v)).toBe(0)
  })
})

describe('filterMovementViews', () => {
  const views = buildMovementViews(
    [
      move({ id: 'a', type: MOVEMENT_TYPES.ADD, qty: 10, businessDate: '2026-09-01' }),
      move({
        id: 'b',
        type: MOVEMENT_TYPES.ISSUE,
        qty: 4,
        businessDate: '2026-09-05',
        source: { kind: 'issue', id: 'b1' },
      }),
      move({
        id: 'c',
        type: MOVEMENT_TYPES.ISSUE,
        qty: 2,
        itemCode: 'PLA-28',
        businessDate: '2026-09-10',
        source: { kind: 'issue', id: 'b1' },
      }),
      move({
        id: 'd',
        type: MOVEMENT_TYPES.ADJUST,
        qty: -1,
        businessDate: '2026-09-12',
        source: { kind: 'import', id: null },
      }),
    ],
    CTX,
  )
  const ids = (q: Partial<MovementsQuery>): string[] =>
    filterMovementViews(views, query(q)).map((v) => v.id)

  it('keeps everything with no filter', () => {
    expect(ids({})).toEqual(['d', 'c', 'b', 'a'])
  })

  it('filters by any of the chosen types', () => {
    expect(ids({ types: ['صرف'] })).toEqual(['c', 'b'])
    expect(ids({ types: ['صرف', 'تسوية'] })).toEqual(['d', 'c', 'b'])
  })

  it('filters by an inclusive date range, either end open, swapped ends fixed', () => {
    expect(ids({ from: '2026-09-05', to: '2026-09-10' })).toEqual(['c', 'b'])
    expect(ids({ from: '2026-09-10' })).toEqual(['d', 'c'])
    expect(ids({ to: '2026-09-01' })).toEqual(['a'])
    expect(ids({ from: '2026-09-10', to: '2026-09-05' })).toEqual(['c', 'b'])
  })

  it('filters by item code, part of a code, or the name with Arabic folding', () => {
    expect(ids({ item: 'PLA-28' })).toEqual(['c'])
    expect(ids({ item: 'pla' })).toEqual(['c'])
    expect(ids({ item: 'مسمار' })).toEqual(['d', 'b', 'a'])
    expect(ids({ item: 'شريحه ساق' })).toEqual(['c'])
    expect(ids({ item: 'cortical' })).toEqual(['d', 'b', 'a'])
    expect(ids({ item: '   ' })).toEqual(['d', 'c', 'b', 'a'])
  })

  it('filters by source and combines every filter', () => {
    expect(ids({ sources: ['import', 'manual'] })).toEqual(['d', 'a'])
    expect(ids({ sources: ['issue'], item: 'SCR', types: ['صرف'] })).toEqual(['b'])
  })

  it('matches an item by every word', () => {
    expect(matchesItem({ searchText: 'scr-01 مسمار عظم' }, 'عظم مسمار')).toBe(true)
    expect(matchesItem({ searchText: 'scr-01 مسمار عظم' }, 'مسمار ساق')).toBe(false)
  })
})

describe('movementTotals', () => {
  it('counts, sums in and out, and nets the value', () => {
    const views = buildMovementViews(
      [
        move({ type: MOVEMENT_TYPES.ADD, qty: 10, priceMinor: 1000 }),
        move({ type: MOVEMENT_TYPES.ISSUE, qty: 4, priceMinor: 1000 }),
        move({ type: MOVEMENT_TYPES.ADJUST, qty: -1, priceMinor: 250 }),
        move({ type: MOVEMENT_TYPES.RETURN, qty: 2, priceMinor: 500 }),
      ],
      CTX,
    )
    expect(movementTotals(views)).toEqual({
      count: 4,
      inQty: 12,
      outQty: 5,
      valueMinor: 10000 - 4000 - 250 + 1000,
    })
    expect(movementTotals([])).toEqual({ count: 0, inQty: 0, outQty: 0, valueMinor: 0 })
  })
})

describe('the address', () => {
  it('reads the documented parameters', () => {
    const q = queryFromParams(
      new URLSearchParams(
        'type=صرف&type=مرتجع,تسوية&type=junk&from=2026-09-01&to=bad&item=SCR-01&source=import&source=استلام&source=x',
      ),
    )
    expect(q).toEqual({
      types: ['صرف', 'مرتجع', 'تسوية'],
      from: '2026-09-01',
      to: null,
      item: 'SCR-01',
      sources: ['import', 'receipt'],
    })
  })

  it('reads an empty address as no filter', () => {
    expect(queryFromParams(new URLSearchParams())).toEqual(EMPTY_QUERY)
    expect(queryFromParams(new URLSearchParams('type=صرف&type=صرف')).types).toEqual(['صرف'])
  })

  it('writes a query back in a stable order and round-trips', () => {
    const q = query({
      types: ['تسوية', 'إضافة'],
      from: '2026-09-01',
      to: '2026-09-30',
      item: ' SCR-01 ',
      sources: ['manual', 'receipt'],
    })
    const params = paramsFromQuery(q)
    expect(params.toString()).toBe(
      new URLSearchParams(
        'type=إضافة&type=تسوية&from=2026-09-01&to=2026-09-30&item=SCR-01&source=receipt&source=manual',
      ).toString(),
    )
    expect(queryFromParams(params)).toEqual({
      ...q,
      types: ['إضافة', 'تسوية'],
      item: 'SCR-01',
      sources: ['receipt', 'manual'],
    })
    expect(paramsFromQuery(EMPTY_QUERY).toString()).toBe('')
  })

  it('knows when a query is empty and how many filters are on', () => {
    expect(isEmptyQuery(EMPTY_QUERY)).toBe(true)
    expect(isEmptyQuery(query({ item: '  ' }))).toBe(true)
    expect(isEmptyQuery(query({ to: '2026-01-01' }))).toBe(false)
    expect(activeFilterCount(EMPTY_QUERY)).toBe(0)
    expect(
      activeFilterCount(
        query({ types: ['صرف'], sources: ['issue'], from: '2026-01-01', item: 'x' }),
      ),
    ).toBe(4)
  })

  it('toggles a value in a list', () => {
    expect(toggle(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggle(['a', 'b'], 'a')).toEqual(['b'])
  })
})

describe('presetRange', () => {
  it('gives today, the week since Saturday, and the month so far', () => {
    // 2026-12-21 is a Monday.
    expect(presetRange('today', '2026-12-21')).toEqual({ from: '2026-12-21', to: '2026-12-21' })
    expect(presetRange('week', '2026-12-21')).toEqual({ from: '2026-12-19', to: '2026-12-21' })
    expect(presetRange('month', '2026-12-21')).toEqual({ from: '2026-12-01', to: '2026-12-21' })
  })

  it('starts the week on the day itself on a Saturday, and crosses months and years', () => {
    expect(presetRange('week', '2026-12-19').from).toBe('2026-12-19')
    expect(presetRange('week', '2026-12-25').from).toBe('2026-12-19') // Friday
    expect(presetRange('week', '2027-01-01').from).toBe('2026-12-26')
  })

  it('names the preset a query equals', () => {
    const today = '2026-12-21'
    expect(activePreset(query(presetRange('week', today)), today)).toBe('week')
    expect(activePreset(query(presetRange('today', today)), today)).toBe('today')
    expect(activePreset(query({ from: '2026-12-02', to: today }), today)).toBeNull()
    expect(activePreset(EMPTY_QUERY, today)).toBeNull()
  })
})
