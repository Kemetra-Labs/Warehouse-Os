import { describe, expect, it } from 'vitest'
import { recentNames } from '../../../src/domain/recentNames'

describe('recentNames', () => {
  it('lists each name once, the most used first, without blanks', () => {
    expect(recentNames(['ب', ' أ ', 'أ', '', '  ', 'ج', 'أ', 'ج'])).toEqual(['أ', 'ج', 'ب'])
  })
  it('stops at the limit', () => {
    expect(recentNames(['أ', 'ب', 'ج'], 2)).toHaveLength(2)
  })
})
