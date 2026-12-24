import type { DetectedCode } from './types'

type Frame = Pick<HTMLVideoElement, 'videoWidth' | 'videoHeight' | 'clientWidth' | 'clientHeight'>

/**
 * The codes the person can see, the one nearest the middle first. The camera is shown as a strip
 * (`object-fit: cover`), while the detector reads the whole frame: without this, a card above or
 * below the strip would be counted too. A code with no known place is kept.
 */
export function inView(codes: readonly DetectedCode[], video: Frame): readonly DetectedCode[] {
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight)
  if (!Number.isFinite(scale) || scale <= 0) return codes
  const placed = codes.map((code) => {
    const box = code.boundingBox
    if (!box) return { code, seen: true, far: 0 }
    const dx = Math.abs(box.x + box.width / 2 - videoWidth / 2)
    const dy = Math.abs(box.y + box.height / 2 - videoHeight / 2)
    const seen =
      dx - box.width / 2 < clientWidth / scale / 2 && dy - box.height / 2 < clientHeight / scale / 2
    return { code, seen, far: Math.hypot(dx, dy) }
  })
  return placed
    .filter((p) => p.seen)
    .sort((a, b) => a.far - b.far)
    .map((p) => p.code)
}
