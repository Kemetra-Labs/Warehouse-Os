import { describe, expect, it } from 'vitest'
import { fitWithin, SMALL_LIMIT, smallPhotoSchema } from '../../../src/domain/photos'

describe('fitWithin', () => {
  it('keeps the shape, on either side, and never enlarges', () => {
    expect(fitWithin(4000, 3000, 1200)).toEqual({ width: 1200, height: 900 })
    expect(fitWithin(3000, 4000, 320)).toEqual({ width: 240, height: 320 })
    expect(fitWithin(200, 100, 1200)).toEqual({ width: 200, height: 100 })
    expect(fitWithin(9000, 3, 320)).toEqual({ width: 320, height: 1 })
  })
})

describe('smallPhotoSchema', () => {
  it('takes a JPEG data URL within the limit only', () => {
    const ok = (small: string) =>
      smallPhotoSchema.safeParse({ itemCode: 'A', version: 'v', small }).success
    expect(ok('data:image/jpeg;base64,AA')).toBe(true)
    expect(ok('javascript:alert(1)')).toBe(false)
    expect(ok(`data:image/jpeg;base64,${'A'.repeat(SMALL_LIMIT)}`)).toBe(false)
  })
})
