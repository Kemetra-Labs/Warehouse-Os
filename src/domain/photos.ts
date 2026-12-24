import { z } from 'zod'

/** An item's photos are JPEGs kept as data URLs: Firestore holds them, so no paid storage is needed. */
export const JPEG = 'data:image/jpeg;base64,'

/** Limits in characters, as the rules have them. */
export const SMALL_LIMIT = 40_000
export const LARGE_LIMIT = 400_000

const jpeg = (limit: number) => z.string().startsWith(JPEG).max(limit)

/** Shared by the two sizes of one photo: a large one left in the cache from before never matches. */
const version = z.string().min(1).max(40)

/** The photo of the lists. Every device holds all of them, so they show offline. */
export const smallPhotoSchema = z.object({
  itemCode: z.string().min(1),
  small: jpeg(SMALL_LIMIT),
  version,
})
export type SmallPhoto = z.infer<typeof smallPhotoSchema>

/** The photo of the item card, read when it is opened. */
export const largePhotoSchema = z.object({
  itemCode: z.string().min(1),
  large: jpeg(LARGE_LIMIT),
  version,
})

export interface PhotoPair {
  readonly small: string
  readonly large: string
}

/** The size that fits a square of `side`, keeping the shape. Never larger than it was. */
export function fitWithin(
  width: number,
  height: number,
  side: number,
): { readonly width: number; readonly height: number } {
  const scale = Math.min(1, side / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}
