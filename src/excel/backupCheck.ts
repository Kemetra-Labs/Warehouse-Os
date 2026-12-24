import { z } from 'zod'

/**
 * How a backup tells that it is whole: its first row lists how many documents of each kind it
 * holds, and every row carries a mark worked out from its own text. A file that lost rows, or
 * whose text was edited, says so before anything is restored. An older app ignores both.
 */
export const manifestSchema = z.object({
  madeAtMs: z.number(),
  counts: z.record(z.string(), z.number().int().min(0)),
})
export type Manifest = z.infer<typeof manifestSchema>

/** FNV-1a over the row's text. It finds damage and stray edits; it is no signature. */
export function rowMark(type: string, id: string, part: number, text: string): string {
  let hash = 0x811c9dc5
  for (const char of [type, id, String(part), text].join('\u0000')) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193)
  }
  // A letter first, so that no spreadsheet program takes it for a number.
  return `x${(hash >>> 0).toString(16).padStart(8, '0')}`
}
