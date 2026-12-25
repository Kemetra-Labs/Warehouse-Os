import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useReportDoubt } from './reportDoubt'
import { cairoTime, cairoToday } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { HOSPITAL_NAME, STORE_NAME } from '../../../app/nav'
import { Button } from '../../components/Button'
import { usePageBar } from '../../components/PageBar'
import { useKeptTail } from '../useKeptTail'
import { usePrintedAt } from '../usePrintedAt'
import styles from './Reports.module.css'

const MINISTRY = ['وزارة الصحة والسكان', 'مديرية الشئون الصحية بالقليوبية', HOSPITAL_NAME]
const DOWNLOAD_FAILED = 'ما قدرناش نجهّز الملف. جرّب تاني.'

/** Who signs: the box's heading, and the name when it is known before printing. */
export type Signature = string | { readonly role: string; readonly name: string }

export interface ReportShellProps {
  readonly title: string
  /** Under the title, on screen and on paper: the month, the cover. */
  readonly subtitle?: ReactNode
  /** The choices: never printed. */
  readonly controls?: ReactNode
  readonly children: ReactNode
  readonly onDownload?: () => Promise<void>
  /** Who signs the paper. None leaves the signatures out. */
  readonly signatures?: readonly Signature[]
  readonly empty?: boolean
  /** The screen it belongs to; the More screen unless it says otherwise. */
  readonly back?: { readonly to: string; readonly label: string }
  /** Portrait paper; the wide tables lie down. */
  readonly portrait?: boolean
  /** The time of printing beside its day. */
  readonly timed?: boolean
  /** A sheet to cut up (cards): nothing on the paper but the children. */
  readonly bare?: boolean
  /** What the print button says, when it prints more than this one paper. */
  readonly printLabel?: string
}

/** The day the paper is printed, and the time where one more document can still change it. */
function Stamp({ timed }: { readonly timed: boolean }) {
  const now = usePrintedAt()
  const doubt = useReportDoubt()
  return (
    <p className={styles.stamp}>
      طُبع بتاريخ {formatDay(cairoToday(now))}
      {timed ? ` الساعة ${cairoTime(now)}` : ''}
      {doubt ? ` · ${doubt.paper}` : ''}
    </p>
  )
}

/** Whose paper it is, at the head of it. */
function Official() {
  return (
    <div className={styles.official} aria-hidden="true">
      {MINISTRY.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>{STORE_NAME}</p>
    </div>
  )
}

function PaperFoot(props: {
  readonly signatures: readonly Signature[]
  readonly timed?: boolean | undefined
  readonly bare?: boolean | undefined
}) {
  const { signatures, timed = false, bare = false } = props
  return (
    <footer
      className={styles.paperFoot}
      aria-hidden="true"
      // A paper nobody signs, and a sheet of cards to cut up, are left as they are.
      data-tail={signatures.length > 0 && !bare ? true : undefined}
    >
      {signatures.length > 0 ? (
        <div className={styles.signatures}>
          {signatures.map((s) => {
            const { role, name } = typeof s === 'string' ? { role: s, name: '' } : s
            return (
              <p key={role}>
                <b>{role}</b>
                <span>الاسم:{name === '' ? '' : ` ${name}`}</span>
                <span>التوقيع:</span>
              </p>
            )
          })}
        </div>
      ) : null}
      <Stamp timed={timed} />
    </footer>
  )
}

/**
 * One more paper that prints after the report on screen, on a page of its own: a heading, a table
 * and signatures like any report. The screen never shows it.
 */
export function ReportPaper(props: {
  readonly title: string
  readonly subtitle: ReactNode
  readonly signatures: readonly Signature[]
  readonly children: ReactNode
}) {
  const paper = useRef<HTMLElement>(null)
  useKeptTail(paper)
  return (
    <section
      ref={paper}
      className={`${styles.report} ${styles.paperOnly}`}
      data-report
      data-testid="report-paper"
      aria-hidden="true"
    >
      <Official />
      <header className={styles.head}>
        <h2 className={styles.title}>{props.title}</h2>
        <p className={styles.subtitle}>{props.subtitle}</p>
      </header>
      {props.children}
      <PaperFoot signatures={props.signatures} />
    </section>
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
  const doubt = useReportDoubt()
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
      <Official />
      {doubt ? (
        <p className={styles.notice} role="status" data-testid="report-doubt">
          {doubt.screen}
        </p>
      ) : null}
      <header className={styles.head}>
        <div>
          <h1 data-page-title id="report-title" className={styles.title}>
            {title}
          </h1>
          {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
        </div>
        <div className={styles.actions}>
          <Button variant="primary" disabled={empty} onClick={() => window.print()}>
            {props.printLabel ?? 'اطبع'}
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
      <PaperFoot signatures={signatures} timed={props.timed} bare={props.bare} />
    </section>
  )
}
