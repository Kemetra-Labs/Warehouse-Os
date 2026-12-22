import { expect, it } from 'vitest'
import { itemLabel } from '../../../src/domain/itemLabel'

it('puts the size after the name, and nothing when there is no size', () => {
  expect(itemLabel({ nameAr: 'مسمار قشري', size: '3.5x20' })).toBe('مسمار قشري 3.5x20')
  expect(itemLabel({ nameAr: 'مسمار قشري', size: '' })).toBe('مسمار قشري')
})
