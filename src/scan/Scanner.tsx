import { useEffect, useRef, useState } from 'react'
import { classify } from '../domain/search'
import { createCameraSource } from './camera'
import { signal } from './feedback'
import { createScanGate } from './gate'
import styles from './Scanner.module.css'
import type { ScanCode, ScanFeedback, ScanSession, ScanSource } from './types'

export interface ScannerProps {
  /** Called once per counted code. The answer drives the outline: tick for known, cross for unknown, mark for not counted. */
  readonly onCode: (code: ScanCode) => ScanFeedback
  /** The camera and detector. Tests pass a fake; the default is the real camera. */
  readonly source?: ScanSource
  /** The camera is missing or was refused. The scanner hides itself; typed search stays. */
  readonly onUnavailable?: () => void
  /** Fill the parent's height (the docked camera of the counting step) instead of a fixed strip. */
  readonly fill?: boolean
  /**
   * The camera is a small strip for now: a tap enlarges it instead of pausing. A paused strip
   * still resumes first.
   */
  readonly onEnlarge?: () => void
  /** What this screen says for a read that was not used, instead of the receipt's words. */
  readonly blockedLabel?: string
  /** What to point the camera at, when it is not a box. */
  readonly hint?: string
}

type Status = 'starting' | 'ready' | 'unavailable'

const OUTLINE_MS = 700
const GLYPHS: Readonly<Record<ScanFeedback, string>> = {
  known: 'M4.5 9.5l3 2.8L13.5 6',
  unknown: 'M5.5 5.5l7 7M12.5 5.5l-7 7',
  blocked: 'M9 4v6M9 13v.5',
}
const LABELS: Readonly<Record<ScanFeedback, string>> = {
  known: 'اتقرا',
  unknown: 'الباركود مش معروف',
  blocked: 'ما اتحسبش. كمّل السطر المفتوح',
}

/** The button's name says what a tap does now. */
const ACTION_LABELS = {
  scanning: 'إيقاف المسح مؤقتًا',
  paused: 'كمّل المسح',
  strip: 'كبّر الكاميرا',
} as const

const defaultSource = createCameraSource()

/** What the gate counts once: the box's GTIN when the code carries one, else the code itself. */
function gateKey(rawValue: string): string {
  const c = classify(rawValue)
  return c.kind === 'gtin' ? `gtin:${c.gtin}` : rawValue
}

/**
 * Camera viewfinder. The whole view is one button (pause or resume, and its name says which),
 * scanning is continuous,
 * and each counted code gets a beep, a vibration and a coloured outline with a glyph.
 */
export function Scanner({
  onCode,
  source = defaultSource,
  onUnavailable,
  fill = false,
  onEnlarge,
  blockedLabel = LABELS.blocked,
  hint = 'وجّه الكاميرا على باركود العلبة',
}: ScannerProps) {
  const labelOf = (kind: ScanFeedback): string => (kind === 'blocked' ? blockedLabel : LABELS[kind])
  const videoRef = useRef<HTMLVideoElement>(null)
  const onCodeRef = useRef(onCode)
  const onUnavailableRef = useRef(onUnavailable)
  const sessionRef = useRef<ScanSession | null>(null)
  const pausedRef = useRef(false)
  const [gate] = useState(() => createScanGate())
  const [status, setStatus] = useState<Status>('starting')
  const [paused, setPaused] = useState(false)
  const [torch, setTorch] = useState<'none' | 'off' | 'on'>('none')
  const [flash, setFlash] = useState<{ kind: ScanFeedback; id: number } | null>(null)

  useEffect(() => {
    onCodeRef.current = onCode
    onUnavailableRef.current = onUnavailable
  })

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let cancelled = false
    let session: ScanSession | null = null

    const handle = (code: ScanCode): void => {
      const key = gateKey(code.rawValue)
      if (pausedRef.current || !gate.accept(key)) return
      const kind = onCodeRef.current(code)
      if (kind === 'blocked') gate.release(key)
      signal(kind)
      setFlash((prev) => ({ kind, id: (prev?.id ?? 0) + 1 }))
    }
    const giveUp = (): void => {
      if (cancelled) return
      setStatus('unavailable')
      onUnavailableRef.current?.()
    }

    source
      .hasCamera()
      .then((ok) => (ok && !cancelled ? source.start(video, handle) : null))
      .then((started) => {
        if (started === null) return giveUp()
        if (cancelled) return started.stop()
        session = started
        sessionRef.current = started
        setTorch(started.setTorch ? 'off' : 'none')
        setStatus('ready')
      })
      .catch(giveUp)

    return () => {
      cancelled = true
      session?.stop()
      sessionRef.current = null
    }
  }, [source, gate])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), OUTLINE_MS)
    return () => clearTimeout(t)
  }, [flash])

  // The screen stays on while boxes are being counted. The lock drops by itself when the app is
  // left, so it is asked for again on the way back. A refusal changes nothing.
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null
    let over = false
    const hold = (): void => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock
        ?.request('screen')
        .then((l) => {
          if (over) return void l.release()
          lock = l
        })
        .catch(() => undefined)
    }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', hold)
      void lock?.release().catch(() => undefined)
    }
  }, [])

  const toggleTorch = (): void => {
    const on = torch !== 'on'
    sessionRef.current
      ?.setTorch?.(on)
      .then(() => setTorch(on ? 'on' : 'off'))
      .catch(() => setTorch('none'))
  }

  const toggle = (): void => {
    const next = !pausedRef.current
    pausedRef.current = next
    sessionRef.current?.setPaused(next)
    setPaused(next)
  }

  if (status === 'unavailable') return null
  const strip = onEnlarge !== undefined && !paused
  return (
    <div
      className={`${styles.root} ${fill ? styles.fill : ''}`}
      data-paused={paused}
      data-strip={strip || undefined}
    >
      <button
        type="button"
        className={styles.view}
        aria-label={ACTION_LABELS[paused ? 'paused' : strip ? 'strip' : 'scanning']}
        onClick={strip ? onEnlarge : toggle}
      >
        <video ref={videoRef} className={styles.video} muted playsInline />
        <span className={styles.frame} aria-hidden="true" />
        {flash ? (
          <span
            key={flash.id}
            className={`${styles.outline} ${styles[flash.kind]}`}
            data-feedback={flash.kind}
          >
            <svg viewBox="0 0 18 18" aria-hidden="true" focusable="false" className={styles.glyph}>
              <path d={GLYPHS[flash.kind]} />
            </svg>
            <span>{labelOf(flash.kind)}</span>
          </span>
        ) : null}
        <span className={styles.hint}>
          {paused
            ? 'المسح واقف. المس الشاشة عشان تكمّل'
            : strip
              ? 'المس عشان تكبّر الكاميرا'
              : hint}
        </span>
      </button>
      {torch === 'none' ? null : (
        <button
          type="button"
          className={styles.torch}
          aria-pressed={torch === 'on'}
          onClick={toggleTorch}
        >
          الكشاف
        </button>
      )}
      <p className={styles.live} role="status">
        {flash ? labelOf(flash.kind) : ''}
      </p>
    </div>
  )
}
