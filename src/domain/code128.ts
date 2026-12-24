import { barsPath } from './ean13'

/**
 * Code 128 (set B) as bars: the item's own code on the printed card of an item that has no
 * barcode of its own. Each entry is the widths of three bars and three spaces, bar first.
 */
const WIDTHS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 ' +
  '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
  '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 ' +
  '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
  '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 ' +
  '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
  '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
  '114131 311141 411131 211412 211214 211232'
).split(' ')
const START_B = 104
const STOP = '2331112'

const modulesOf = (widths: string): string =>
  [...widths].map((w, i) => (i % 2 === 0 ? '1' : '0').repeat(Number(w))).join('')

/** The modules as `0` and `1` (a bar), or null when a character is not printable ASCII. */
export function code128Modules(text: string): string | null {
  if (!/^[ -~]+$/.test(text)) return null
  const values = [...text].map((ch) => ch.charCodeAt(0) - 32)
  const check = values.reduce((sum, v, i) => sum + v * (i + 1), START_B) % 103
  return [START_B, ...values, check]
    .map((v) => WIDTHS[v] ?? '')
    .concat(STOP)
    .map(modulesOf)
    .join('')
}

/** The bars as one SVG path with its width in modules. */
export function code128Path(
  text: string,
  height: number,
): { readonly path: string; readonly modules: number } | null {
  const modules = code128Modules(text)
  return modules === null ? null : { path: barsPath(modules, height), modules: modules.length }
}
