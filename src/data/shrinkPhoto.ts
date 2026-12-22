import { fitWithin, LARGE_LIMIT, SMALL_LIMIT, type PhotoPair } from '../domain/photos'

export class PhotoError extends Error {}

const UNREADABLE = 'الصورة دي مش مفهومة. جرّب صورة تانية (JPG أو PNG).'

const LARGE_SIDE = 1200
const SMALL_SIDE = 320
const QUALITIES = [0.8, 0.65, 0.5, 0.35]
/** Tried in turn when even the lowest quality is too large. */
const SHRINK = [1, 0.75, 0.5]

function draw(image: ImageBitmap, side: number): HTMLCanvasElement {
  const { width, height } = fitWithin(image.width, image.height, side)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new PhotoError(UNREADABLE)
  // A see-through PNG would turn black as a JPEG.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)
  return canvas
}

function encode(image: ImageBitmap, side: number, limit: number): string {
  for (const shrink of SHRINK) {
    const canvas = draw(image, side * shrink)
    for (const quality of QUALITIES) {
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.length <= limit) return url
    }
  }
  throw new PhotoError(UNREADABLE)
}

/**
 * A photo as the camera gave it, made into the two sizes that are kept. Drawing it again also
 * drops what the camera wrote in the file, such as the place it was taken.
 */
export async function shrinkPhoto(file: Blob): Promise<PhotoPair> {
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new PhotoError(UNREADABLE)
  }
  try {
    return {
      large: encode(image, LARGE_SIDE, LARGE_LIMIT),
      small: encode(image, SMALL_SIDE, SMALL_LIMIT),
    }
  } finally {
    image.close()
  }
}
