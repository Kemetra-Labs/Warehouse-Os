import { expect, it } from 'vitest'
import { docNo, itemLabel, ltr, ltrNumbers, paperNo, unmarked } from '../../../src/domain/itemLabel'

it('puts the size after the name, and nothing when there is no size', () => {
  expect(itemLabel({ nameAr: 'مسمار قشري', size: '3.5x20' })).toBe('مسمار قشري \u200E3.5x20\u200E')
  expect(itemLabel({ nameAr: 'مسمار قشري', size: '' })).toBe('مسمار قشري')
})

it('marks a number that Arabic text would turn round, and leaves nothing as nothing', () => {
  expect(ltr(' 2026-118 ')).toBe('\u200E2026-118\u200E')
  expect(ltr(' ')).toBe('')
})

it('marks only the numbers of papers that are written in parts', () => {
  expect(docNo(' 19808953 ')).toBe('19808953')
  expect(docNo('2026-118')).toBe('\u200F\u200E2026-118\u200E\u200F')
  expect(docNo('INV-9')).toBe('\u200F\u200EINV-9\u200E\u200F')
  expect(paperNo('')).toBe('—')
  expect(paperNo(undefined)).toBe('—')
  expect(paperNo('77/2')).toBe('\u200F\u200E77/2\u200E\u200F')
  expect(ltrNumbers('استلام إذن 2026-118')).toBe('استلام إذن \u200F\u200E2026-118\u200E\u200F')
  expect(ltrNumbers('فاتورة INV-2026-118، سليم/تالف')).toBe(
    'فاتورة \u200F\u200EINV-2026-118\u200E\u200F، سليم/تالف',
  )
  expect(unmarked(docNo('2026-118'))).toBe('2026-118')
  expect(ltrNumbers('أذون 1001، 1002')).toBe('أذون 1001، 1002')
})
