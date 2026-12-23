import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router'
import { cairoTime, cairoToday } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { HOSPITAL_NAME, STORE_NAME } from '../../../app/nav'
import { Button } from '../../components/Button'
import { usePageBar } from '../../components/PageBar'
import { useKeptTail } from '../useKeptTail'
import styles from './Reports.module.css'

const MINISTRY = ['وزارة الصحة والسكان', 'مديرية الشئون الصحية بالقليوبية', HOSPITAL_NAME]
const DOWNLOAD_FAILED = 'ما قدرناش نجهّز الملف. جرّب تاني.'

export interface ReportShellProps {
  readonly title: string
  /** Under the title, on screen and on paper: the month, the cover. */
  readonly subtitle?: ReactNode
  /** The choices: never printed. */
  readonly controls?: ReactNode
  readonly children: ReactNode
  readonly onDownload?: () => Promise<void>
  /** Who signs the paper. None leaves the signatures out. */
  readonly signatures?: readonly string[]
  readonly empty?: boolean
  /** The screen it belongs to; the More screen unless it says otherwise. */
  readonly back?: { readonly to: string; readonly label: string }
  /** Portrait paper; the wide tables lie down. */
  readonly portrait?: boolean
  /** The time of printing beside its day. */
  readonly timed?: boolean
  /** A sheet to cut up (cards): nothing on the paper but the children. */
  readonly bare?: boolean
}

/** The day the paper is printed, and the time where one more document can still change it. */
function Stamp({ timed }: { readonly timed: boolean }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    // The screen can have been open for hours: the time is read again as the paper is made.
    const read = (): void => flushSync(() => setNow(new Date()))
    window.addEventListener('beforeprint', read)
    return () => window.removeEventListener('beforeprint', read)
  }, [])
  return (
    <p className={styles.stamp}>
      طُبع بتاريخ {formatDay(cairoToday(now))}
      {timed ? ` الساعة ${cairoTime(now)}` : ''}
    </p>
  )
}

/**
 * One report: on screen, a table with its choices above it; on paper, the official heading, the
 * same table, and the signatures. "اطبع" opens the browser's own print window, so what is on
 * screen is what comes out.
 */
export function ReportShell(props: ReportShellProps) {
  const { title, subtitle, controls, children, onDownload, signatures = [], empty } = props
  const { back = { to: '/more', label: 'المزيد' } } = props
  usePageBar(title, back)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const paper = useRef<HTMLElement>(null)
  useKeptTail(paper)
  const download = (): void => {
    if (!onDownload) return
    setBusy(true)
    setError(null)
    onDownload()
      .catch(() => setError(DOWNLOAD_FAILED))
      .finally(() => setBusy(false))
  }
  return (
    <section
      ref={paper}
      className={props.portrait ? styles.portrait : styles.report}
      data-report
      data-bare={props.bare ? 'true' : undefined}
      aria-labelledby="report-title"
    >
      <nav data-page-back className={styles.back} aria-label="تنقل">
        <Link to={back.to}>{back.label}</Link>
      </nav>
      <div className={styles.official} aria-hidden="true">
        {MINISTRY.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p>{STORE_NAME}</p>
      </div>
      <header className={styles.head}>
        <div>
          <h1 data-page-title id="report-title" className={styles.title}>
            {title}
          </h1>
          {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
        </div>
        <div className={styles.actions}>
          <Button variant="primary" disabled={empty} onClick={() => window.print()}>
            اطبع
          </Button>
          {onDownload ? (
            <Button disabled={empty || busy} onClick={download}>
              {busy ? 'جاري التجهيز...' : 'نزّل إكسيل'}
            </Button>
          ) : null}
        </div>
      </header>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {controls ? <div className={styles.controls}>{controls}</div> : null}
      {children}
      <footer
        className={styles.paperFoot}
        aria-hidden="true"
        // A paper nobody signs, and a sheet of cards to cut up, are left as they are.
        data-tail={signatures.length > 0 && !props.bare ? true : undefined}
      >
        {signatures.length > 0 ? (
          <div className={styles.signatures}>
            {signatures.map((s) => (
              <p key={s}>
                <b>{s}</b>
                <span>الاسم:</span>
                <span>التوقيع:</span>
              </p>
            ))}
          </div>
        ) : null}
        <Stamp timed={props.timed ?? false} />
      </footer>
    </section>
  )
}
