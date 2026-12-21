import { Link } from 'react-router'
import styles from './Home.module.css'

export type TileTone = 'short' | 'attn' | 'count'

export interface TileProps {
  readonly value: number
  readonly label: string
  readonly tone: TileTone
  /** The glyph on a filled tile. A tile at zero goes hollow with a plain ring instead. */
  readonly glyph: string
  /** The list behind the number, already filtered. */
  readonly to: string
}

/**
 * A state tile: filled with its colour when something needs you, hollow at zero. The form (solid
 * or hollow) and the glyph carry the state as well as the hue. A tap opens the list it counts.
 */
export function Tile({ value, label, tone, glyph, to }: TileProps) {
  const filled = value > 0
  return (
    <Link
      to={to}
      className={`${styles.tile} ${filled ? styles[tone] : styles.hollow}`}
      aria-label={`${label}: ${value}، افتح القايمة`}
    >
      <b>{value}</b>
      <span>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          {filled ? <path d={glyph} /> : <circle cx="8" cy="8" r="5.5" />}
        </svg>
        {label}
      </span>
    </Link>
  )
}
