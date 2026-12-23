import { describe, expect, it } from 'vitest'
import { isUnusualPieces, isUnusualPrice, usualPieces } from '../../../src/domain/unusual'
import { mov } from '../../helpers/exportFixtures'

const receipt = (id: string, qty: number, line = 1) =>
  mov({ id: `${id}-L${line}`, qty, source: { kind: 'receipt', id } })

describe('usualPieces', () => {
  it('takes the most one document held, its batches summed', () => {
    const usual = usualPieces([receipt('a', 3), receipt('a', 4, 2), receipt('b', 5)], 'إضافة')
    expect(usual.get('SCR-01')).toBe(7)
  })

  it('has nothing to say of an item seen once', () => {
    expect(usualPieces([receipt('a', 3), receipt('a', 4, 2)], 'إضافة').size).toBe(0)
  })

  it('leaves out what was cancelled, the opening balances and the other kind', () => {
    const wrong = receipt('w', 200)
    const usual = usualPieces(
      [
        receipt('a', 3),
        receipt('b', 5),
        wrong,
        mov({ id: `rev-${wrong.id}`, type: 'تسوية', qty: -200, reverses: wrong.id }),
        mov({ qty: 900, note: 'رصيد افتتاحي', source: { kind: 'import', id: null } }),
        mov({ type: 'صرف', qty: 80, source: { kind: 'issue', id: 'b1' } }),
      ],
      'إضافة',
    )
    expect(usual.get('SCR-01')).toBe(5)
  })

  it('takes workbook rows of one day and number as one document, others each on its own', () => {
    const row = (qty: number, docNumber: string | null = null) =>
      mov({ type: 'صرف', qty, docNumber, source: { kind: 'import', id: null } })
    expect(usualPieces([row(2), row(3)], 'صرف').get('SCR-01')).toBe(3)
    expect(usualPieces([row(10, '7'), row(10, '7'), row(4, '8')], 'صرف').get('SCR-01')).toBe(20)
    expect(usualPieces([row(10, '7'), row(10, '7')], 'صرف').size).toBe(0)
  })

  it('takes off what came back of a batch, unless the return was cancelled', () => {
    const out = (id: string, qty: number) =>
      mov({ id: `${id}-L1`, type: 'صرف', qty, source: { kind: 'issue', id } })
    const back = mov({ id: 'ret', type: 'مرتجع', qty: 180, source: { kind: 'manual', id: 'b' } })
    const batches = [out('a', 3), out('b', 200)]
    expect(usualPieces([...batches, back], 'صرف').get('SCR-01')).toBe(20)
    const undone = mov({ id: 'rev-ret', type: 'تسوية', qty: -180, reverses: 'ret' })
    expect(usualPieces([...batches, back, undone], 'صرف').get('SCR-01')).toBe(200)
  })
})

describe('what is asked about', () => {
  it('asks about many times the usual, never about a few pieces or an unknown item', () => {
    expect(isUnusualPieces(21, 5)).toBe(true)
    expect(isUnusualPieces(20, 5)).toBe(false)
    expect(isUnusualPieces(9, 1)).toBe(false)
    expect(isUnusualPieces(10, 1)).toBe(true)
    expect(isUnusualPieces(1000, undefined)).toBe(false)
  })

  it('asks about a price twice or half the one before', () => {
    expect(isUnusualPrice(200, 100)).toBe(true)
    expect(isUnusualPrice(199, 100)).toBe(false)
    expect(isUnusualPrice(50, 100)).toBe(true)
    expect(isUnusualPrice(51, 100)).toBe(false)
    // No price yet, or none written: the zero-price warning speaks for that.
    expect(isUnusualPrice(500, 0)).toBe(false)
    expect(isUnusualPrice(0, 500)).toBe(false)
  })
})
