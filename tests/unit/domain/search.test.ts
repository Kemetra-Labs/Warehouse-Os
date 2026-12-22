import { describe, expect, it } from 'vitest'
import {
  classify,
  normalizeArabic,
  normalizeDigits,
  normalizeGtin,
  parseGs1,
  resolve,
  searchItems,
  suggestItems,
} from '../../../src/domain/search'

const GS = '\x1d'

describe('normalizeDigits', () => {
  it('converts Arabic-Indic and Eastern Persian digits', () => {
    expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789')
    expect(normalizeDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789')
    expect(normalizeDigits('SCR-٠١')).toBe('SCR-01')
  })
})

describe('normalizeGtin', () => {
  it('turns a GTIN-14 with a leading 0 into GTIN-13', () => {
    expect(normalizeGtin('06221234567890')).toBe('6221234567890')
  })
  it('turns a 12-digit UPC-A into GTIN-13', () => {
    expect(normalizeGtin('012345678905')).toBe('0012345678905')
  })
  it('leaves 8 and 13 digits alone', () => {
    expect(normalizeGtin('12345670')).toBe('12345670')
    expect(normalizeGtin('6221234567890')).toBe('6221234567890')
  })
  it('keeps a GTIN-14 without a leading 0', () => {
    expect(normalizeGtin('16221234567897')).toBe('16221234567897')
  })
})

describe('classify', () => {
  it('classifies 13 digits as GTIN', () => {
    expect(classify('6221234567890')).toMatchObject({ kind: 'gtin', gtin: '6221234567890' })
  })
  it('normalises 12 and 14 digit GTINs', () => {
    expect(classify('012345678905')).toMatchObject({ kind: 'gtin', gtin: '0012345678905' })
    expect(classify('06221234567890')).toMatchObject({ kind: 'gtin', gtin: '6221234567890' })
  })
  it('classifies 1-4 digits as a page number', () => {
    expect(classify('7')).toEqual({ kind: 'page', page: 7 })
    expect(classify('1234')).toEqual({ kind: 'page', page: 1234 })
  })
  it('classifies item codes in any case, upper-cased', () => {
    expect(classify('SCR-01')).toEqual({ kind: 'code', code: 'SCR-01' })
    expect(classify('pla-123')).toEqual({ kind: 'code', code: 'PLA-123' })
  })
  it('classifies 8 and 9 digits as ambiguous (GTIN or authority code)', () => {
    expect(classify('12345670')).toEqual({ kind: 'ambiguous', value: '12345670' })
    expect(classify('70000409')).toEqual({ kind: 'ambiguous', value: '70000409' })
    expect(classify('150004771')).toEqual({ kind: 'ambiguous', value: '150004771' })
  })
  it('sends 5-7 and 10-11 digits to name search', () => {
    for (const d of ['12345', '123456', '1234567', '1234567890', '12345678901']) {
      expect(classify(d).kind).toBe('name')
    }
  })
  it('classifies everything else as a name', () => {
    expect(classify('مسمار عظم')).toEqual({ kind: 'name', query: 'مسمار عظم' })
    expect(classify('SCR-')).toMatchObject({ kind: 'name' })
    expect(classify('SCR-0')).toMatchObject({ kind: 'name' })
    expect(classify('')).toEqual({ kind: 'name', query: '' })
  })
  it('reads a code typed in a hurry', () => {
    for (const typed of ['SCR-1', 'scr1', 'scr 1', 'SCR01', 'scr-١']) {
      expect(classify(typed)).toEqual({ kind: 'code', code: 'SCR-01' })
    }
  })
  it('trims whitespace and normalises Arabic digits first', () => {
    expect(classify('  ٧  ')).toEqual({ kind: 'page', page: 7 })
    expect(classify('٦٢٢١٢٣٤٥٦٧٨٩٠')).toMatchObject({ kind: 'gtin', gtin: '6221234567890' })
    expect(classify('١٢٣٤٥٦٧٠')).toEqual({ kind: 'ambiguous', value: '12345670' })
    expect(classify(' scr-٠١ ')).toEqual({ kind: 'code', code: 'SCR-01' })
  })
  it('parses a GS1 element string with GS separators', () => {
    const r = classify(`010622123456789017270331${'10'}LOT42${GS}21XYZ`)
    expect(r).toEqual({
      kind: 'gtin',
      gtin: '6221234567890',
      expiry: '2027-03-31',
      batchNo: 'LOT42',
    })
  })
  it('parses a GS1 element string with the batch last and no separator', () => {
    expect(classify('0106221234567890172703311075B')).toMatchObject({
      kind: 'gtin',
      expiry: '2027-03-31',
      batchNo: '75B',
    })
  })
  it('parses the parenthesised form', () => {
    expect(classify('(01)06221234567890(17)261100(10)AB-9')).toEqual({
      kind: 'gtin',
      gtin: '6221234567890',
      expiry: '2026-11',
      batchNo: 'AB-9',
    })
  })
  it('gives plain GTINs null expiry and batch', () => {
    expect(classify('6221234567890')).toEqual({
      kind: 'gtin',
      gtin: '6221234567890',
      expiry: null,
      batchNo: null,
    })
  })
})

describe('parseGs1', () => {
  it('returns null for non GS1 input', () => {
    expect(parseGs1('hello')).toBeNull()
    expect(parseGs1('6221234567890')).toBeNull()
    expect(parseGs1('(17)261100(10)X')).toBeNull() // no GTIN
  })
  it('strips a symbology identifier', () => {
    expect(parseGs1(']d201062212345678901726110010X')?.batchNo).toBe('X')
  })
  it('handles an invalid expiry month as null', () => {
    expect(parseGs1('(01)06221234567890(17)261500')?.expiry).toBeNull()
  })
  it('handles a fixed-length AI after the batch with a separator', () => {
    const r = parseGs1(`01062212345678901047${GS}17270331`)
    expect(r?.batchNo).toBe('47')
    expect(r?.expiry).toBe('2027-03-31')
  })
  it('reads day 00 as the whole month, stored like a typed MM/YYYY', () => {
    expect(parseGs1('(01)06221234567890(17)261200')?.expiry).toBe('2026-12')
  })
  it('reads an exact day expiry', () => {
    expect(parseGs1('(01)06221234567890(17)270315')?.expiry).toBe('2027-03-15')
  })
  it('stops at an unknown AI without throwing', () => {
    const r = parseGs1('01062212345678909999abc')
    expect(r?.gtin).toBe('6221234567890')
  })
})

describe('normalizeArabic', () => {
  it('folds alef forms, ya, ta marbuta, tatweel and diacritics', () => {
    expect(normalizeArabic('أإآ')).toBe('ااا')
    expect(normalizeArabic('على')).toBe('علي')
    expect(normalizeArabic('مسطرة')).toBe('مسطره')
    expect(normalizeArabic('مســمار')).toBe('مسمار')
    expect(normalizeArabic('مِسْمَار')).toBe('مسمار')
  })
})

describe('searchItems', () => {
  const items = [
    { code: 'SCR-01', nameAr: 'مسمار عظم', nameEn: 'Bone Screw' },
    { code: 'SCR-02', nameAr: 'مسمار نخاعي', nameEn: 'Spinal screw' },
    { code: 'PLA-01', nameAr: 'شريحة', nameEn: '' },
    { code: 'PLA-02', nameAr: 'أداة قياس', nameEn: undefined },
  ]
  it('returns every match as a list', () => {
    expect(searchItems(items, 'مسمار').map((i) => i.code)).toEqual(['SCR-01', 'SCR-02'])
  })
  it('matches English names case-insensitively', () => {
    expect(searchItems(items, 'bone').map((i) => i.code)).toEqual(['SCR-01'])
  })
  it('uses Arabic normalisation', () => {
    expect(searchItems(items, 'اداه قياس').map((i) => i.code)).toEqual(['PLA-02'])
    expect(searchItems(items, 'شريحه').map((i) => i.code)).toEqual(['PLA-01'])
  })
  it('requires all words to match', () => {
    expect(searchItems(items, 'مسمار نخاعي').map((i) => i.code)).toEqual(['SCR-02'])
  })
  it('matches digits in a name whichever digits the name or the query uses', () => {
    const named = [{ code: 'PLA-09', nameAr: 'شريحة ٣ ثقوب', nameEn: '' }]
    expect(searchItems(named, 'شريحة 3').map((i) => i.code)).toEqual(['PLA-09'])
    expect(searchItems(named, 'شريحه ٣').map((i) => i.code)).toEqual(['PLA-09'])
  })
  it('returns nothing for an empty query or no match', () => {
    expect(searchItems(items, '  ')).toEqual([])
    expect(searchItems(items, 'zzz')).toEqual([])
  })
})

describe('resolve (FR-020)', () => {
  const items = [
    { code: 'SCR-01', nameAr: 'مسمار عظم', gtins: ['12345670'], authorityCode: null },
    { code: 'SCR-02', nameAr: 'مسمار نخاعي', gtins: [], authorityCode: '12345670' },
    { code: 'PLA-01', nameAr: 'شريحة', gtins: ['6221234567890'], authorityCode: '70000409' },
  ]
  it('returns every item matching an 8-digit value as GTIN or authority code', () => {
    const r = resolve(items, classify('12345670'))
    expect(r.map((i) => i.code)).toEqual(['SCR-01', 'SCR-02'])
  })
  it('finds an item by its authority code alone', () => {
    expect(resolve(items, classify('70000409')).map((i) => i.code)).toEqual(['PLA-01'])
  })
  it('resolves a GTIN, an item code and a name; a page resolves to nothing', () => {
    expect(resolve(items, classify('6221234567890')).map((i) => i.code)).toEqual(['PLA-01'])
    expect(resolve(items, classify('scr-02')).map((i) => i.code)).toEqual(['SCR-02'])
    expect(resolve(items, classify('شريحة')).map((i) => i.code)).toEqual(['PLA-01'])
    expect(resolve(items, classify('7'))).toEqual([])
  })
  it('resolves a page number to the items on that page', () => {
    const paged = [
      { code: 'SCR-01', nameAr: 'أ', gtins: [], page: 7 },
      { code: 'SCR-02', nameAr: 'ب', gtins: [], page: 7 },
      { code: 'PLA-01', nameAr: 'ج', gtins: [], page: 8 },
    ]
    expect(resolve(paged, classify('7')).map((i) => i.code)).toEqual(['SCR-01', 'SCR-02'])
    expect(resolve(paged, classify('9'))).toEqual([])
  })
  it('returns nothing when no item matches', () => {
    expect(resolve(items, classify('99999999'))).toEqual([])
  })
})

describe('suggestItems', () => {
  const items = [
    { code: 'NAL-01', nameAr: 'نخاعي للفخذ', gtins: ['6221234567890'], page: 8 },
    { code: 'NAL-07', nameAr: 'نخاعي للساق', gtins: [], page: 8, authorityCode: '70000409' },
    { code: 'SCR-01', nameAr: 'مسمار قشري', nameEn: 'Cortical screw', gtins: [], page: 10 },
    { code: 'PLA-11', nameAr: 'شريحة أمامية', gtins: ['12345670'], page: 1 },
  ]
  const codes = (text: string, limit?: number) =>
    suggestItems(items, text, limit).map((i) => i.code)

  it('suggests nothing for empty or blank input', () => {
    expect(codes('')).toEqual([])
    expect(codes('   ')).toEqual([])
  })
  it('a page number suggests the items on that page, and only those', () => {
    expect(codes('8')).toEqual(['NAL-01', 'NAL-07'])
    expect(codes('1')).toEqual(['PLA-11'])
    expect(codes('٨')).toEqual(['NAL-01', 'NAL-07'])
    expect(codes('9')).toEqual([])
  })
  it('a part of a code suggests its items, and a whole code finds one', () => {
    expect(codes('nal')).toEqual(['NAL-01', 'NAL-07'])
    expect(codes('nal-0')).toEqual(['NAL-01', 'NAL-07'])
    expect(codes('nal0')).toEqual(['NAL-01', 'NAL-07'])
    expect(codes('pla1')).toEqual(['PLA-11'])
    expect(codes('pla-11')).toEqual(['PLA-11'])
    expect(codes('-01')).toEqual(['NAL-01', 'SCR-01'])
  })
  it('an Arabic name matches with the letters folded, and an English name matches too', () => {
    expect(codes('شريحه امامية')).toEqual(['PLA-11'])
    expect(codes('نخاعى')).toEqual(['NAL-01', 'NAL-07'])
    expect(codes('cortical')).toEqual(['SCR-01'])
  })
  it('a GTIN or an 8-digit number finds its item', () => {
    expect(codes('6221234567890')).toEqual(['NAL-01'])
    expect(codes('12345670')).toEqual(['PLA-11'])
    expect(codes('70000409')).toEqual(['NAL-07'])
    expect(codes('6221234567899')).toEqual([])
  })
  it('puts exact matches before part-of-code matches, without repeating an item', () => {
    const both = [
      { code: 'ABC-01', nameAr: 'شيء', gtins: [], page: 4 },
      { code: 'ZZZ-01', nameAr: 'abc', gtins: [], page: 3 },
    ]
    expect(suggestItems(both, 'abc').map((i) => i.code)).toEqual(['ZZZ-01', 'ABC-01'])
  })
  it('stops at the limit (6 by default)', () => {
    const many = Array.from({ length: 10 }, (_, n) => ({
      code: `ABC-${String(n).padStart(2, '0')}`,
      nameAr: `صنف ${n}`,
      gtins: [],
      page: 5,
    }))
    expect(suggestItems(many, '5')).toHaveLength(6)
    expect(suggestItems(many, 'abc', 3)).toHaveLength(3)
    expect(suggestItems(many, 'abc', 0)).toEqual([])
  })
})

describe('searching by size', () => {
  const sized = [
    { code: 'SCR-01', page: 12, nameAr: 'مسمار غالق', size: '3.5 × 34', gtins: [] },
    { code: 'PLA-01', page: 8, nameAr: 'شريحة للكعبرة', size: '4.5 × 12', gtins: [] },
    { code: 'PLA-02', page: 9, nameAr: 'شريحة للكعبرة', size: '4.5 × 6', gtins: [] },
  ]
  const codes = (text: string): string[] => suggestItems(sized, text).map((i) => i.code)

  it('finds a size alone, written either way, and with the name', () => {
    expect(codes('4.5')).toEqual(['PLA-01', 'PLA-02'])
    expect(codes('4,5x12')).toEqual(['PLA-01'])
    expect(codes('كعبرة 4.5*6')).toEqual(['PLA-02'])
  })

  it('a bare number is a page first, then a size', () => {
    expect(codes('12')).toEqual(['SCR-01', 'PLA-01'])
    expect(codes('34')).toEqual(['SCR-01'])
    expect(codes('3')).toEqual([])
  })

  it('Enter on a bare number finds the size too, when no item is on that page', () => {
    expect(resolve(sized, classify('34')).map((i) => i.code)).toEqual(['SCR-01'])
    expect(resolve(sized, classify('12')).map((i) => i.code)).toEqual(['SCR-01'])
  })
})
