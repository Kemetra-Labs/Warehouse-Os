import { code128Modules } from '../domain/code128'

/** Empty modules each side, that a scanner needs. */
const QUIET = 10
/** Pixels of one module: whole, so no bar is blurred when it is printed larger or smaller. */
const SCALE = 4
const HEIGHT = 80

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes: readonly number[]): number =>
  (bytes.reduce((c, b) => (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>>
  0

function adler32(bytes: readonly number[]): number {
  let a = 1
  let b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

const u32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u16le = (n: number): number[] => [n & 255, n >>> 8]

function chunk(name: string, data: readonly number[]): number[] {
  const body = [...[...name].map((c) => c.charCodeAt(0)), ...data]
  return [...u32(data.length), ...body, ...u32(crc32(body))]
}

/**
 * A Code 128 as a black and white PNG data URL, for an Excel file: a sheet draws no bars of its own.
 * Written by hand and not compressed (some 7 KB), so it needs no canvas and no library. Null
 * when the text cannot be a Code 128.
 */
export function code128Png(text: string): string | null {
  const bars = code128Modules(text)
  if (bars === null) return null
  const quiet = '0'.repeat(QUIET)
  const pixels = [...`${quiet}${bars}${quiet}`].map((m) => m.repeat(SCALE)).join('')
  // One bit a pixel, 1 is white; the filter byte of the row comes first.
  const row = [0]
  for (let i = 0; i < pixels.length; i += 8) {
    const bits = pixels.slice(i, i + 8).padEnd(8, '0')
    row.push(~Number.parseInt(bits, 2) & 255)
  }
  const raw = Array.from({ length: HEIGHT }, () => row).flat()
  // One stored deflate block holds up to 65,535 bytes: far more than a permit's code needs.
  const zlib = [0x78, 0x01, 1, ...u16le(raw.length), ...u16le(~raw.length & 0xffff), ...raw]
  const png = [
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...u32(pixels.length), ...u32(HEIGHT), 1, 0, 0, 0, 0]),
    ...chunk('IDAT', [...zlib, ...u32(adler32(raw))]),
    ...chunk('IEND', []),
  ]
  return `data:image/png;base64,${btoa(String.fromCharCode(...png))}`
}
