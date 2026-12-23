import { syncLabel, type SyncState } from '../../data/sync'
import styles from './SyncPill.module.css'

export interface SyncPillProps {
  readonly state: SyncState
  /** The server has not answered yet: nothing is known, so the pill never says synced. */
  readonly checking?: boolean
  /** Live updates stopped: what the server holds is no longer known. */
  readonly stopped?: boolean
  /** False when the browser reports no network. A calm note, never an error. Default: online. */
  readonly online?: boolean
  /** Opens the unsent documents screen. The pill is a button in every state. */
  readonly onOpen?: () => void
}

type PillKind = SyncState['kind'] | 'offline' | 'checking' | 'stopped'

/** Each state has its own glyph, so the colour is never the only signal. */
const GLYPHS: Readonly<Record<PillKind, { dashed: boolean; mark: string }>> = {
  synced: { dashed: false, mark: 'M5 8.2l2 2 4-4.4' },
  pending: { dashed: true, mark: '' },
  checking: { dashed: true, mark: '' },
  failed: { dashed: false, mark: 'M8 4.5v4.2M8 11.3v.4' },
  unreadable: { dashed: false, mark: 'M8 4.5v4.2M8 11.3v.4' },
  stopped: { dashed: true, mark: 'M8 4.5v4.2M8 11.3v.4' },
  // A ring with a bar through it: "no network", drawn, not a font character.
  offline: { dashed: true, mark: 'M3.5 12.5l9-9' },
}

function Glyph({ kind }: { readonly kind: PillKind }) {
  const { dashed, mark } = GLYPHS[kind]
  return (
    <svg viewBox="0 0 16 16" className={styles.glyph} aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6.5" strokeDasharray={dashed ? '3 2.5' : undefined} />
      {mark ? <path d={mark} /> : null}
    </svg>
  )
}

/** What the pill says. What needs the user always wins: being offline does not. */
export function pillView(
  state: SyncState,
  online: boolean,
  checking = false,
  stopped = false,
): { readonly kind: PillKind; readonly label: string } {
  if (stopped && online && state.kind === 'synced') return { kind: 'stopped', label: 'التحديث وقف' }
  if (checking && online && state.kind === 'synced') return { kind: 'checking', label: 'بيراجع…' }
  if (state.kind === 'failed' || state.kind === 'unreadable' || online)
    return { kind: state.kind, label: syncLabel(state) }
  const waiting = state.kind === 'pending' ? ` · ${state.count} مستنية` : ''
  return { kind: 'offline', label: `أوفلاين${waiting}` }
}

/**
 * Station-bar pill: a solid ring with a tick when synced, a dashed ring while writes wait, a ring
 * with a bar when there is no network (muted: offline is normal), and a ring with a mark when
 * something failed to send or could not be read. Always a 44 px button that opens the unsent documents.
 */
export function SyncPill({
  state,
  checking = false,
  stopped = false,
  online = true,
  onOpen,
}: SyncPillProps) {
  const { kind, label } = pillView(state, online, checking, stopped)
  return (
    <button
      type="button"
      className={`${styles.pill} ${styles[kind]}`}
      onClick={onOpen}
      aria-live="polite"
      aria-label={`${label}، افتح المستندات اللي ما اتبعتتش`}
      data-kind={kind}
    >
      <Glyph kind={kind} />
      <span key={label} className={styles.label}>
        {label}
      </span>
    </button>
  )
}
