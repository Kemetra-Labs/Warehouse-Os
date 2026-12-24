import { describe, expect, it } from 'vitest'
import {
  backupDiffs,
  pageClashes,
  pickedPatch,
  pickKey,
  workbookDiffs,
  type ItemDiff,
} from '../../../src/domain/itemDiffs'
import { item } from '../../helpers/exportFixtures'

const all = (diffs: readonly ItemDiff[]) =>
  new Set(diffs.flatMap((d) => d.fields.map((f) => pickKey(d.item.code, f))))

describe('workbookDiffs', () => {
  it('names each field that differs, with both values, and leaves out equal items', () => {
    const here = [item('SCR-01', { priceMinor: 500 }), item('SCR-02')]
    expect(workbookDiffs([item('SCR-01'), item('SCR-02'), item('SCR-03')], here)).toEqual([
      { item: here[0], fields: [{ field: 'priceMinor', here: 500, file: 12_550 }] },
    ])
  })

  it('takes an empty cell for no answer, and spaces for no difference', () => {
    const here = [item('SCR-01', { material: 'تيتانيوم', reorderManual: 4, nameAr: 'مسمار  طويل' })]
    const file = item('SCR-01', { material: '', supplier: '', priceMinor: 0, nameAr: 'مسمار طويل' })
    expect(workbookDiffs([file], here)).toEqual([])
  })

  it('leaves out a value that only stands in for an empty cell', () => {
    const here = [item('SCR-01', { unit: 'علبة', active: false })]
    expect(workbookDiffs([item('SCR-01')], here)[0]?.fields).toHaveLength(2)
    expect(workbookDiffs([item('SCR-01')], here, { 'SCR-01': ['unit', 'active'] })).toEqual([])
  })

  it('never speaks of what the workbook has no column for', () => {
    const here = [item('SCR-01', { location: 'رف 3', authorityCode: '12345678' })]
    const { authorityCode: _a, ...file } = item('SCR-01')
    expect(workbookDiffs([file], here)).toEqual([])
  })

  it('adds a barcode to the ones the item has, and says when another item has it', () => {
    const here = [item('SCR-01', { gtins: ['11111111'] }), item('SCR-02', { gtins: ['22222222'] })]
    const diffs = workbookDiffs([item('SCR-01', { gtins: ['22222222'] })], here)
    expect(diffs[0]?.fields).toEqual([
      { field: 'gtins', here: '11111111', file: '22222222', heldBy: 'SCR-02' },
    ])
    expect(pickedPatch(diffs[0]!, all(diffs))).toEqual({ gtins: ['11111111', '22222222'] })
    expect(pickedPatch(diffs[0]!, new Set())).toEqual({})
  })
})

describe('picks', () => {
  it('forgets a pick once the program holds another value than the one it was made over', () => {
    const file = [item('SCR-01', { nameAr: 'الملف' })]
    const picks = all(workbookDiffs(file, [item('SCR-01', { nameAr: 'قديم' })]))
    const [now] = workbookDiffs(file, [item('SCR-01', { nameAr: 'أحدث' })])
    expect(pickedPatch(now!, picks)).toEqual({})
  })

  it('finds a page that another item keeps, and lets two items swap theirs', () => {
    const here = [item('SCR-01', { page: 1 }), item('SCR-02', { page: 2 })]
    const diffs = workbookDiffs([item('SCR-01', { page: 2 }), item('SCR-02', { page: 1 })], here)
    expect(pageClashes(diffs, all(diffs), here)).toEqual([])
    expect(pageClashes(diffs, all(diffs.slice(0, 1)), here)).toEqual([
      { code: 'SCR-01', page: 2, other: 'SCR-02' },
    ])
  })
})

describe('backupDiffs', () => {
  it('tells an empty value from a written one, and ignores the order of barcodes', () => {
    const here = [item('SCR-01', { material: 'صلب', gtins: ['11111111', '22222222'] })]
    const file = (gtins: string[]) => [item('SCR-01', { gtins })]
    expect(backupDiffs(file(['22222222', '11111111']), here)[0]?.fields).toEqual([
      { field: 'material', here: 'صلب', file: '' },
    ])
    expect(backupDiffs(file([]), here)[0]?.fields.map((f) => f.field)).toEqual([
      'material',
      'gtins',
    ])
  })
})
