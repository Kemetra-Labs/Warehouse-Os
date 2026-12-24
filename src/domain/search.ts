export interface Gs1Parsed {
  readonly gtin: string
  readonly expiry: string | null
  readonly batchNo: string | null
}

export type SearchClass =
  | {
      readonly kind: 'gtin'
      readonly gtin: string
      readonly expiry: string | null
      readonly batchNo: string | null
    }
  | { readonly kind: 'ambiguous'; readonly value: string }
  | { readonly kind: 'page'; readonly page: number }
  | { readonly kind: 'code'; readonly code: string }
  | { readonly kind: 'name'; readonly query: string }

const GS = '\x1d'
/** Application identifiers with a fixed data length (digits). */
const FIXED_AI: Readonly<Record<string, number>> = {
  '01': 14,
  '02': 14,
  '11': 6,
  '13': 6,
  '15': 6,
  '17': 6,
}
/** Application identifiers with variable length, ended by a GS or the end of the string. */
const VARIABLE_AI: readonly string[] = ['10', '21', '22', '30', '37']

export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0)
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660)
  })
}

/** GTIN-14 with a leading 0 -> GTIN-13; 12-digit UPC-A -> GTIN-13 (leading 0 added). */
export function normalizeGtin(digits: string): string {
  if (digits.length === 14 && digits.startsWith('0')) return digits.slice(1)
  if (digits.length === 12) return `0${digits}`
  return digits
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * YYMMDD -> YYYY-MM-DD. Day 00 means the whole month (GS1 rule), stored as `YYYY-MM` like a typed
 * `MM/YYYY`, so a scanned and a typed expiry of the same batch are the same batch.
 */
function expiryFromYymmdd(v: string): string | null {
  if (!/^\d{6}$/.test(v)) return null
  const year = 2000 + Number(v.slice(0, 2))
  const month = Number(v.slice(2, 4))
  const day = Number(v.slice(4, 6))
  if (month < 1 || month > 12) return null
  const mm = String(month).padStart(2, '0')
  if (day === 0) return `${year}-${mm}`
  if (day > lastDayOfMonth(year, month)) return null
  return `${year}-${mm}-${String(day).padStart(2, '0')}`
}

function collectParenthesised(s: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of s.matchAll(/\((\d{2,4})\)([^(]*)/g)) {
    out.set(m[1] ?? '', (m[2] ?? '').split(GS).join(''))
  }
  return out
}

function collectRaw(s: string): Map<string, string> {
  const out = new Map<string, string>()
  let pos = 0
  while (pos < s.length) {
    if (s[pos] === GS) {
      pos += 1
      continue
    }
    const ai = s.slice(pos, pos + 2)
    const fixed = FIXED_AI[ai]
    if (fixed !== undefined) {
      const value = s.slice(pos + 2, pos + 2 + fixed)
      if (value.length < fixed) break
      out.set(ai, value)
      pos += 2 + fixed
    } else if (VARIABLE_AI.includes(ai)) {
      const end = s.indexOf(GS, pos + 2)
      const stop = end === -1 ? s.length : end
      out.set(ai, s.slice(pos + 2, stop))
      pos = stop
    } else {
      break
    }
  }
  return out
}

/** The text was a barcode number, which a handheld reader types by itself. */
export const isBarcode = (cls: SearchClass): boolean =>
  cls.kind === 'gtin' || cls.kind === 'ambiguous'

/** What a handheld reader can type into the wrong field: a barcode, or the code on a printed card. */
export const isReaderText = (cls: SearchClass): boolean => isBarcode(cls) || cls.kind === 'code'

/** Parses a GS1 element string (raw with GS separators, or the parenthesised form). */
export function parseGs1(input: string): Gs1Parsed | null {
  const s = input.trim().replace(/^\][A-Za-z]\d/, '')
  let elements: Map<string, string>
  if (s.startsWith('(')) elements = collectParenthesised(s)
  else if (/^01\d{14}/.test(s)) elements = collectRaw(s)
  else return null
  const raw = elements.get('01')
  if (raw === undefined || !/^\d{14}$/.test(raw)) return null
  const exp = elements.get('17')
  const batch = elements.get('10')
  return {
    gtin: normalizeGtin(raw),
    expiry: exp === undefined ? null : expiryFromYymmdd(exp),
    batchNo: batch === undefined || batch === '' ? null : batch,
  }
}

export function classify(input: string): SearchClass {
  const s = normalizeDigits(input.trim())
  const gs1 = parseGs1(s)
  if (gs1) return { kind: 'gtin', ...gs1 }
  // 8-9 digits: an EAN-8 or an authority code (FR-020); the caller looks up both.
  if (/^\d{8,9}$/.test(s)) return { kind: 'ambiguous', value: s }
  if (/^(\d{12}|\d{13}|\d{14})$/.test(s)) {
    return { kind: 'gtin', gtin: normalizeGtin(s), expiry: null, batchNo: null }
  }
  if (/^\d{1,4}$/.test(s)) return { kind: 'page', page: Number(s) }
  // "NAL-04", and as it is typed in a hurry: "nal4", "NAL 4", "nal-4".
  const code = /^([A-Za-z]{3})[\s-]?(\d{1,3})$/.exec(s)
  // No item is number 0, so "nal-0" is a code still being typed.
  if (code && Number(code[2]) > 0) {
    return {
      kind: 'code',
      code: `${(code[1] ?? '').toUpperCase()}-${(code[2] ?? '').padStart(2, '0')}`,
    }
  }
  return { kind: 'name', query: s }
}

/** Folds alef forms, ya, ta marbuta; strips tatweel and diacritics; lower-cases. */
export function normalizeArabic(input: string): string {
  return input
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
}

/**
 * A person's or a company's name as it is compared. Names are typed by hand: letter forms, dots,
 * spaces and invisible direction marks must not split one in two. Empty when nothing is left.
 */
export const nameKey = (name: string): string =>
  normalizeArabic(normalizeDigits(name))
    .replace(/\p{Cf}/gu, '')
    .replace(/ٱ/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[ئی]/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[\s.]+/g, '')

/** The plural words the storekeeper says, as the workbook writes them (one piece per item). */
const SINGULARS: Readonly<Record<string, string>> = {
  شرائح: 'شريح',
  شرايح: 'شريح',
  مسامير: 'مسمار',
  مثبتات: 'مثبت',
  اسلاك: 'سلك',
  دبابيس: 'دبوس',
}

/** One way to write a size: `4,5` is `4.5`, and `×`, `*` or `x` between numbers is one sign. */
const foldSizes = (text: string): string =>
  text.replace(/(\d),(?=\d)/g, '$1.').replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1x')

/**
 * A typed word without its article: "الكعبرة" and "للكعبرة" both look for "كعبره". Short words
 * keep their letters, so "الم" does not become "م".
 */
const withoutArticle = (word: string): string => word.replace(/^(وال|بال|لل|ال)(?=\S{3})/, '')

/** The same, and in the singular the item names are written in. */
function stem(word: string): string {
  const bare = withoutArticle(word)
  return SINGULARS[bare] ?? bare
}

/** The words of a search, folded the way the item names are. A size is searched number by number. */
export function searchWords(query: string): string[] {
  return foldSizes(normalizeArabic(normalizeDigits(query)))
    .split(/\s+/)
    .flatMap((w) => (/^\d[\d.]*(x\d[\d.]*)+$/.test(w) ? w.split('x') : [w]))
    .filter((w) => w !== '' && !/^[x×*]$/.test(w))
    .map(stem)
}

/** An item's text as search reads it. */
export const searchHay = (text: string): string => foldSizes(normalizeArabic(normalizeDigits(text)))

/** One typed word, folded and without its article, for text that is not an item's name. */
export const plainWord = (word: string): string => withoutArticle(searchHay(word))

/** Search over the names and the size. Every word must match; all matches are returned. */
export function searchItems<
  T extends {
    readonly nameAr: string
    readonly nameEn?: string | undefined
    readonly size?: string | undefined
  },
>(items: readonly T[], query: string): T[] {
  const words = searchWords(query)
  if (words.length === 0) return []
  return items.filter((item) => {
    const hay = searchHay(`${item.nameAr} ${item.nameEn ?? ''} ${item.size ?? ''}`)
    return words.every((w) => hay.includes(w))
  })
}

export interface Identifiable {
  readonly code: string
  readonly gtins: readonly string[]
  readonly authorityCode?: string | null | undefined
}

/** Every item whose GTIN list or authority code equals `value` (8-9 digit lookup, FR-020). */
export function findByNumber<T extends Identifiable>(items: readonly T[], value: string): T[] {
  return items.filter((i) => i.gtins.includes(value) || i.authorityCode === value)
}

/** Every item holding exactly this GTIN. */
export function findByGtin<T extends Identifiable>(items: readonly T[], gtin: string): T[] {
  return items.filter((i) => i.gtins.includes(gtin))
}

/** Items with this number in their size: "4.5 × 12" holds 4.5 and 12. */
const withSizeNumber = <T extends { readonly size?: string | undefined }>(
  items: readonly T[],
  n: number,
): T[] =>
  items.filter((i) =>
    searchHay(i.size ?? '')
      .match(/\d+(\.\d+)?/g)
      ?.includes(String(n)),
  )

/**
 * Resolves a classified input against the item list; every match is returned. A bare number is a
 * page; when no item is on that page, it is a size.
 */
export function resolve<
  T extends Identifiable & {
    readonly nameAr: string
    readonly nameEn?: string | undefined
    readonly size?: string | undefined
    readonly page?: number | undefined
  },
>(items: readonly T[], cls: SearchClass): T[] {
  switch (cls.kind) {
    case 'gtin':
      return findByGtin(items, cls.gtin)
    case 'ambiguous':
      return findByNumber(items, cls.value)
    case 'code':
      return items.filter((i) => i.code === cls.code)
    case 'name':
      return searchItems(items, cls.query)
    case 'page': {
      const onPage = items.filter((i) => i.page === cls.page)
      return onPage.length > 0 ? onPage : withSizeNumber(items, cls.page)
    }
  }
}

/** The longest list of suggestions shown under the search box. */
export const SUGGESTION_LIMIT = 6

/**
 * Items to suggest while the user types, with the same matching as Enter (`classify` +
 * `resolve`). A text that reads as a name or a code also matches a part of an item code
 * ("nal-0", "nal1"), so a half-typed code still finds its items; a bare number is a page first,
 * then a size. Exact matches come first. Empty input gives none.
 */
export function suggestItems<
  T extends Identifiable & {
    readonly nameAr: string
    readonly nameEn?: string | undefined
    readonly size?: string | undefined
    readonly page?: number | undefined
  },
>(items: readonly T[], text: string, limit: number = SUGGESTION_LIMIT): T[] {
  const query = normalizeDigits(text.trim())
  if (query === '' || limit <= 0) return []
  const cls = classify(query)
  const matched = resolve(items, cls)
  // "nal1" and "nal 1" are looked for the way codes are written: "nal-1".
  const needle = query.toLowerCase().replace(/^([a-z]{3})\s?(?=\d)/, '$1-')
  const near =
    cls.kind === 'name' || cls.kind === 'code'
      ? items.filter((i) => i.code.toLowerCase().includes(needle))
      : cls.kind === 'page'
        ? withSizeNumber(items, cls.page)
        : []
  const extra = near.filter((i) => !matched.includes(i))
  return [...matched, ...extra].slice(0, limit)
}

/** Items that share a name and differ by their size, in the order the names first came. */
export interface NameGroup<T> {
  readonly name: string
  readonly items: readonly T[]
}

export function groupByName<T extends { readonly nameAr: string }>(
  items: readonly T[],
): NameGroup<T>[] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const name = item.nameAr.trim()
    const known = groups.get(name)
    if (known) known.push(item)
    else groups.set(name, [item])
  }
  return [...groups].map(([name, members]) => ({ name, items: members }))
}
