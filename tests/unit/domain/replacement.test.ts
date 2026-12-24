import { describe, expect, it } from 'vitest'
import {
  askedQty,
  replacementGroups,
  requestProblem,
  type ReplacementLine,
} from '../../../src/domain/replacement'
import { expiryAlerts } from '../../../src/domain/reports'
import { NO_SUPPLIER } from '../../../src/domain/supplierStatement'
import { item, mov } from '../../helpers/exportFixtures'

const TODAY = '2026-12-24'
const got = (id: string, supplier: string | null, over: Parameters<typeof mov>[0] = {}) =>
  mov({
    id,
    qty: 4,
    batchNo: 'B1',
    expiry: '2027-02',
    supplier,
    docNumber: `D-${id}`,
    source: { kind: 'receipt', id: `r-${id}` },
    ...over,
  })
const groupsOf = (
  movements: ReturnType<typeof mov>[],
  balance = 20,
  supplier = '',
): ReturnType<typeof replacementGroups> =>
  replacementGroups(
    expiryAlerts([{ item: item('SCR-01', { supplier }), balance }], movements, TODAY),
    movements,
  )

describe('batches to ask a company to replace', () => {
  it('goes by who brought the batch, however the name was written, not by the item', () => {
    const groups = groupsOf([got('1', 'النيل'), got('2', 'النيل '), got('3', 'الأمل')], 20, 'غيرهم')
    expect(groups.map((g) => [g.name, g.lines.map((l) => [l.received, l.atMost])])).toEqual([
      ['الأمل', [[4, 4]]],
      ['النيل', [[8, 8]]],
    ])
    expect(groups[1]?.lines[0]?.deliveries).toEqual(['D-1', 'D-2'])
  })

  it('falls back to the item’s company, and lists what has none last', () => {
    const imported = got('1', null, { source: { kind: 'import', id: null } })
    expect(groupsOf([imported], 20, 'النيل')[0]?.name).toBe('النيل')
    // A receipt posted without a company is not put on one.
    expect(groupsOf([got('1', null)], 20, 'النيل')[0]?.name).toBe(NO_SUPPLIER)
    expect(groupsOf([got('1', null), got('2', 'ي')]).map((g) => g.name)).toEqual(['ي', NO_SUPPLIER])
  })

  it('leaves out a cancelled receipt', () => {
    const cancel = mov({ id: 'rev-1', type: 'تسوية', qty: -4, reverses: '1', reason: 'غلط' })
    expect(groupsOf([got('1', 'النيل'), cancel, got('2', 'الأمل')]).map((g) => g.name)).toEqual([
      'الأمل',
    ])
  })

  it('does not ask a company again for what it took back', () => {
    const back = (qty: number) =>
      mov({
        type: 'تسوية',
        qty: -qty,
        batchNo: 'B1',
        expiry: '2027-02',
        supplier: 'النيل',
        reason: 'قربت صلاحيته',
        source: { kind: 'manual', id: 'sr-1' },
      })
    const came = [got('1', 'النيل'), got('2', 'الأمل')]
    const asked = (qty: number) =>
      groupsOf([...came, back(qty)], 8 - qty).map((g) => [g.name, g.lines[0]?.atMost])
    expect(asked(4)).toEqual([['الأمل', 4]])
    expect(asked(1)).toEqual([
      ['الأمل', 4],
      ['النيل', 3],
    ])
  })

  it('never suggests more of an item than is left, the nearest expiry first', () => {
    const lines = groupsOf(
      [got('1', 'النيل', { expiry: '2027-03', batchNo: 'B2' }), got('2', 'النيل')],
      5,
    )[0]?.lines
    expect(lines?.map((l) => [l.batchNo, l.atMost, l.suggested])).toEqual([
      ['B1', 4, 4],
      ['B2', 4, 1],
    ])
  })
})

describe('what a request must hold', () => {
  const [a, b] = groupsOf(
    [got('1', 'النيل'), got('2', 'النيل', { expiry: '2027-03', batchNo: 'B2' })],
    5,
  )[0]!.lines as [ReplacementLine, ReplacementLine]

  it('takes a quantity from one to what can be there, in Arabic digits too', () => {
    expect(['٣', '4', '5', '0', '', 'x'].map((text) => askedQty({ line: a, text }))).toEqual([
      3,
      4,
      null,
      null,
      null,
      null,
    ])
  })

  it('says what is wrong: nothing ticked, a bad quantity, more than the balance', () => {
    expect(requestProblem([])).toContain('علّم')
    expect(requestProblem([{ line: a, text: '9' }])).toContain('لحد 4')
    expect(
      requestProblem([
        { line: a, text: '4' },
        { line: b, text: '2' },
      ]),
    ).toContain('الرصيد 5')
    expect(
      requestProblem([
        { line: a, text: '4' },
        { line: b, text: '1' },
      ]),
    ).toBeNull()
  })
})
