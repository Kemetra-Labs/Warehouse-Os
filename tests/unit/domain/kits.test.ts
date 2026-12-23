import { describe, expect, it } from 'vitest'
import { newIssueDraft } from '../../../src/domain/issue'
import { addRequested } from '../../../src/domain/issueEdit'
import { addKit, kitFrom, kitSchema, removeKit, type Kit } from '../../../src/domain/kits'
import { draftOf, priced, stockOf } from '../../helpers/issueFixtures'

const A = priced('SCR-01', 1_000, { nameAr: 'مسمار' })
const B = priced('PLT-01', 2_000, { nameAr: 'شريحة' })
const OLD = priced('OLD-01', 1_000, { active: false })
const ITEMS = [A, B, OLD]
const stock = stockOf([
  { code: 'SCR-01', qty: 30 },
  { code: 'PLT-01', qty: 4 },
])
const kit = (lines: Kit['lines'], over: Partial<Kit> = {}): Kit => ({
  id: 'k1',
  name: 'طقم فخذ',
  lines,
  ...over,
})
const empty = () => draftOf({ rep: '', permits: [] })
const asked = (d: ReturnType<typeof newIssueDraft>) => d.requested.map((r) => [r.itemCode, r.qty])

describe('kitFrom', () => {
  const draft = addRequested(addRequested(empty(), A, 6, stock), B, 1, stock)

  it('keeps what the batch asks for, under a trimmed name', () => {
    expect(kitFrom(draft, '  طقم فخذ ', [], () => 'new')).toEqual({
      id: 'new',
      name: 'طقم فخذ',
      lines: [
        { itemCode: 'SCR-01', qty: 6 },
        { itemCode: 'PLT-01', qty: 1 },
      ],
    })
  })

  it('takes the place of the kit of the same name', () => {
    const made = kitFrom(draft, ' طقم   فخذ', [kit([], { id: 'old' })], () => 'new')
    expect(made?.id).toBe('old')
  })

  it('keeps sizes apart: 4.5 is not 45', () => {
    const made = kitFrom(draft, 'طقم 4.5', [kit([], { id: 'old', name: 'طقم 45' })], () => 'new')
    expect(made?.id).toBe('new')
  })

  it('makes nothing without a name or items, and never a quantity the rules refuse', () => {
    expect(kitFrom(draft, '   ', [], () => 'x')).toBeNull()
    expect(kitFrom(empty(), 'فاضي', [], () => 'x')).toBeNull()
    const big = addRequested(empty(), A, 500_000, stock)
    const made = kitFrom(big, 'كبير', [], () => 'x')
    expect(kitSchema.safeParse(made).success).toBe(true)
    expect(made?.lines[0]?.qty).toBe(99_999)
  })
})

describe('addKit', () => {
  const both = kit([
    { itemCode: 'SCR-01', qty: 6 },
    { itemCode: 'PLT-01', qty: 1 },
  ])

  it('puts every item on the batch, added to what it already asks for', () => {
    const start = addRequested(empty(), A, 2, stock)
    const { draft, missing } = addKit(start, both, ITEMS, stock)
    expect(asked(draft)).toEqual([
      ['SCR-01', 8],
      ['PLT-01', 1],
    ])
    expect(draft.issued.reduce((n, l) => n + l.qty, 0)).toBe(9)
    expect(missing).toEqual([])
  })

  it('leaves out an item that is stopped or gone, and says which', () => {
    const { draft, missing } = addKit(
      empty(),
      kit([
        { itemCode: 'SCR-01', qty: 1 },
        { itemCode: 'OLD-01', qty: 1 },
        { itemCode: 'GONE', qty: 1 },
      ]),
      ITEMS,
      stock,
    )
    expect(asked(draft)).toEqual([['SCR-01', 1]])
    expect(missing).toEqual(['OLD-01', 'GONE'])
  })

  it('comes off again, leaving what was there before', () => {
    const start = addRequested(empty(), A, 2, stock)
    const { draft } = addKit(start, both, ITEMS, stock)
    const back = removeKit(draft, start, both, stock)
    expect(asked(back)).toEqual([['SCR-01', 2]])
    expect(back.issued.reduce((n, l) => n + l.qty, 0)).toBe(2)
  })
})
