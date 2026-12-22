import { describe, expect, it } from 'vitest'
import { countOf } from '../../../src/domain/arabicCount'

describe('countOf', () => {
  it.each([
    [0, '0 سطر'],
    [1, 'سطر واحد'],
    [2, 'سطرين'],
    [3, '3 سطور'],
    [10, '10 سطور'],
    [11, '11 سطر'],
    [100, '100 سطر'],
    [103, '103 سطور'],
  ])('%i', (n, text) => {
    expect(countOf(n, 'line')).toBe(text)
  })
})
