/**
 * EAN-13 as bars, for the printed item cards: a card whose barcode the app's own camera can read.
 * The first digit is not drawn; it chooses which of the left digits use the G set.
 */
const L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
]
const PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
]

const invert = (bits: string): string => [...bits].map((b) => (b === '0' ? '1' : '0')).join('')
const reverse = (bits: string): string => [...bits].reverse().join('')

export const EAN13_MODULES = 95

/** The 95 modules as `0` and `1` (a bar), or null when the text is not a valid EAN-13. */
export function ean13Modules(gtin: string): string | null {
  if (!/^\d{13}$/.test(gtin)) return null
  const digits = [...gtin].map(Number)
  const sum = digits.slice(0, 12).reduce((n, d, i) => n + d * (i % 2 === 0 ? 1 : 3), 0)
  if ((10 - (sum % 10)) % 10 !== digits[12]) return null
  const parity = PARITY[digits[0] ?? 0] ?? ''
  const left = digits.slice(1, 7).map((d, i) => {
    const bits = L[d] ?? ''
    return parity[i] === 'G' ? reverse(invert(bits)) : bits
  })
  const right = digits.slice(7).map((d) => invert(L[d] ?? ''))
  return `101${left.join('')}01010${right.join('')}101`
}

/** Modules (`1` is a bar) as one SVG path, one unit per module and `height` units tall. */
export const barsPath = (modules: string, height: number): string =>
  [...modules.matchAll(/1+/g)]
    .map((run) => `M${run.index} 0h${run[0].length}v${height}h-${run[0].length}z`)
    .join('')

/** An EAN-13 as one SVG path, or null when the text is not a valid one. */
export function ean13Path(gtin: string, height: number): string | null {
  const modules = ean13Modules(gtin)
  return modules === null ? null : barsPath(modules, height)
}
