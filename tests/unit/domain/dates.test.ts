import { describe, expect, it } from 'vitest'
import { cairoToday, expiryEndDay, isRealDay } from '../../../src/domain/dates'

describe('isRealDay', () => {
  it('accepts real days, a leap day included', () => {
    for (const day of ['2026-12-31', '2028-02-29']) expect(isRealDay(day), day).toBe(true)
  })

  it('rejects days that do not exist, and other text', () => {
    for (const day of ['2027-02-29', '2027-02-30', '2027-13-45', '2027-00-10', '2027-1-1', '']) {
      expect(isRealDay(day), day).toBe(false)
    }
  })
})

describe('expiryEndDay', () => {
  it('rejects a year before 2000, as a month or as a day', () => {
    for (const expiry of ['0999-01', '0999-01-01', '1999-12', '1999-12-31']) {
      expect(expiryEndDay(expiry), expiry).toBeNull()
    }
    expect(expiryEndDay('2000-01')).toBe('2000-01-31')
  })
})

describe('cairoToday', () => {
  it('changes day at midnight in Cairo in winter (UTC+2)', () => {
    expect(cairoToday(new Date('2026-12-21T21:59:59Z'))).toBe('2026-12-21')
    expect(cairoToday(new Date('2026-12-21T22:00:00Z'))).toBe('2026-12-22')
  })

  it('changes day at midnight in Cairo in summer (UTC+3)', () => {
    expect(cairoToday(new Date('2026-07-01T20:59:59Z'))).toBe('2026-07-01')
    expect(cairoToday(new Date('2026-07-01T21:00:00Z'))).toBe('2026-07-02')
  })
})
