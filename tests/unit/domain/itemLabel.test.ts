import { expect, it } from 'vitest'
import { itemLabel, ltr } from '../../../src/domain/itemLabel'

it('puts the size after the name, and nothing when there is no size', () => {
  expect(itemLabel({ nameAr: 'مسمار قشري', size: '3.5x20' })).toBe('مسمار قشري \u200E3.5x20\u200E')
  expect(itemLabel({ nameAr: 'مسمار قشري', size: '' })).toBe('مسمار قشري')
})

it('marks a number that Arabic text would turn round, and leaves nothing as nothing', () => {
  expect(ltr(' 2026-118 ')).toBe('\u200E2026-118\u200E')
  expect(ltr(' ')).toBe('')
})
