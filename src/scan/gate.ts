export interface ScanGateOptions {
  /** After a hit, ignore every code for this long (the green or red outline holds). */
  readonly freezeMs: number
  /** The same code is counted again only after it was out of view for this long. */
  readonly repeatMs: number
  /** The same, for a code whose read was not used. Longer than a frame or two that missed it. */
  readonly releaseMs: number
}

export const DEFAULT_GATE: ScanGateOptions = { freezeMs: 250, repeatMs: 1500, releaseMs: 500 }

export interface ScanGate {
  /** True when this read should count. Call it for every detection, accepted or not. */
  accept(value: string): boolean
  /**
   * The read was not used: the code counts again as soon as it left the view for `releaseMs`,
   * not `repeatMs`. Held still it stays quiet, so it neither buzzes on nor joins by itself.
   */
  release(value: string): void
}

/**
 * Continuous mode reads a code every frame. The gate turns that into one count per box:
 * a code held in view keeps refreshing its own timer, so it counts again only after it left.
 * Every counted code keeps its own timer, so a box showing two codes (an EAN-13 and a GS1
 * DataMatrix) does not count again each time the camera reads the other one.
 */
export function createScanGate(
  options: ScanGateOptions = DEFAULT_GATE,
  now: () => number = Date.now,
): ScanGate {
  const lastSeenAt = new Map<string, number>()
  const released = new Set<string>()
  let lastAcceptAt = Number.NEGATIVE_INFINITY

  return {
    accept(value) {
      const t = now()
      for (const [v, seen] of lastSeenAt) {
        const wait = released.has(v) ? options.releaseMs : options.repeatMs
        if (t - seen < wait) continue
        lastSeenAt.delete(v)
        released.delete(v)
      }
      if (lastSeenAt.has(value)) {
        lastSeenAt.set(value, t)
        return false
      }
      if (t - lastAcceptAt < options.freezeMs) return false
      lastSeenAt.set(value, t)
      lastAcceptAt = t
      return true
    },
    release(value) {
      if (lastSeenAt.has(value)) released.add(value)
    },
  }
}
