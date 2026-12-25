/**
 * The short code printed on every permit as a barcode, so the signed paper leads back to its
 * document. It is worked out from the document's id, so nothing is stored for it and a paper printed
 * again carries the same one. A document's own id is too long for bars that a phone reads.
 */
import { normalizeDigits } from './search'

const PREFIX = 'W-'
/** Crockford's base 32: no I, L, O or U, which are read as 1, 0 or V. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LENGTH = 8

const FNV_OFFSET = 0xcbf29ce484222325n
const FNV_PRIME = 0x100000001b3n

/** `W-` and 8 letters: 40 bits, so two documents of one store practically never share one. */
export function voucherCode(documentId: string): string {
  let hash = FNV_OFFSET
  for (const byte of new TextEncoder().encode(documentId)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV_PRIME)
  }
  // The high bits of a short text are mixed least: fold them into the ones that are kept.
  let rest = BigInt.asUintN(40, hash ^ (hash >> 40n))
  let out = ''
  for (let i = 0; i < LENGTH; i += 1) {
    out = (LETTERS[Number(rest & 31n)] ?? '') + out
    rest >>= 5n
  }
  return PREFIX + out
}

/** What the camera read, when it is a permit's code: letter for letter, for a box's EAN-8 is 8 digits too. */
export const readVoucherCode = (raw: string): string | null => {
  const text = raw.trim()
  return parseVoucherCode(text) === text ? text : null
}

/** The code in what was typed, as it is printed; null when it is none. */
export function parseVoucherCode(text: string): string | null {
  const typed = normalizeDigits(text).toUpperCase().replace(/[\s-]/g, '')
  const body = (typed.length === LENGTH + 1 && typed.startsWith('W') ? typed.slice(1) : typed)
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (body.length !== LENGTH || [...body].some((c) => !LETTERS.includes(c))) return null
  return PREFIX + body
}
