import { useEffect, useMemo, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { useSyncState } from '../data/sync'
import { BackLink } from '../ui/components/BackLink'
import { BottomSheet } from '../ui/components/BottomSheet'
import { PageBarProvider, type PageBar } from '../ui/components/PageBar'
import { pillView, SyncPill } from '../ui/components/SyncPill'
import { TaskStateContext, type TaskState } from '../ui/components/TaskState'
import { useWide } from '../ui/screens/movements/useWide'
import {
  backOf,
  HOSPITAL_NAME,
  isTaskPath,
  NAV_ITEMS,
  placeOf,
  QUICK_ACTIONS,
  STORE_NAME,
  type NavIcon,
  type NavItem,
} from './nav'
import { RouteSkeleton } from './RouteSkeleton'
import { ScreenBoundary } from './ScreenBoundary'
import styles from './Shell.module.css'
import { useOnline } from './useOnline'
import { isTraining } from '../training/mode'
import { TrainingBadge, TrainingBanner } from '../training/TrainingMarks'

/** One stroke weight (2) for every icon, as in the status-board mock. */
const ICONS: Readonly<Record<NavIcon, string>> = {
  home: 'M4 11l8-6 8 6v8H4z',
  items: 'M5 6h14M5 12h14M5 18h9',
  documents: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  more: 'M4.5 12h1M11.5 12h1M18.5 12h1',
  receive: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  issue: 'M12 20V8M6 14l6-6 6 6M4 4h16',
}

const PLUS = 'M12 5v14M5 12h14'

function NavGlyph({ icon, className }: { readonly icon: NavIcon; readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? styles.icon}
      aria-hidden="true"
      focusable="false"
    >
      <path d={ICONS[icon]} />
    </svg>
  )
}

function Tab({ item, active }: { readonly item: NavItem; readonly active: boolean }) {
  return (
    <Link
      to={item.to}
      className={`${styles.link} ${active ? styles.active : ''}`}
      aria-current={active ? 'page' : undefined}
    >
      <NavGlyph icon={item.icon} />
      {item.label}
    </Link>
  )
}

export interface ShellProps {
  /** The data has not arrived yet: a skeleton stands in for the screen. */
  readonly loading?: boolean
  /** Live updates stopped after the data loaded: the screens stay, under a note. */
  readonly stale?: boolean
  /** The server has answered since the app opened. */
  readonly confirmed: boolean
}

/** While the first data loads: the shape of a screen, and what to do when there is no network. */
function LoadingScreen({ online }: { readonly online: boolean }) {
  return (
    <>
      <RouteSkeleton />
      {online ? null : (
        <p className={styles.banner} role="status">
          أول مرة على الجهاز ده محتاجة نت عشان بيانات المخزن تنزل. بعد كده هيشتغل من غير نت.
        </p>
      )}
    </>
  )
}

/**
 * Station bar (store, hospital, sync state), routed content, and the navigation: a bottom bar
 * with a centre + on a phone, a side rail with the two jobs in it on a wide screen. A task in
 * progress hides the navigation on a phone; on a wide screen the rail keeps its places.
 */
export function Shell({ loading = false, stale = false, confirmed }: ShellProps) {
  const sync = useSyncState()
  const online = useOnline()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [sheetOpen, setSheetOpen] = useState(false)
  const task = isTaskPath(pathname)
  const wide = useWide()
  const place = placeOf(pathname)
  const [page, setPage] = useState<PageBar | null>(null)
  // A phone says the screen's name and the way back in the station bar; a task has its own bar.
  const bar = wide || task ? null : page
  // The way up the screen itself draws stays in the screen on a wide one; the shell's own, from
  // the address, is drawn by whichever of the two is there.
  const back = backOf(pathname)
  const barBack = page?.back ?? back
  const [start, end] = [NAV_ITEMS.slice(0, 2), NAV_ITEMS.slice(2)]

  // The update snackbar lives outside the router; it reads task mode from the root element so it
  // can move clear of a task screen's fixed footer.
  useEffect(() => {
    const root = document.documentElement
    if (task) root.dataset.task = 'true'
    else delete root.dataset.task
    return () => void delete root.dataset.task
  }, [task])

  const checking = loading || !confirmed
  const pill = useMemo(
    () =>
      isTraining() ? (
        <TrainingBadge />
      ) : (
        <SyncPill
          state={sync}
          checking={checking}
          stopped={stale}
          online={online}
          onOpen={() => void navigate('/unsent')}
        />
      ),
    [sync, checking, stale, online, navigate],
  )
  const { kind } = pillView(sync, online, checking, stale)
  // In training the mark takes the pill's place, and a task shows it for as long as it is open.
  const calm = !isTraining() && (kind === 'synced' || kind === 'pending' || kind === 'checking')
  const taskState = useMemo<TaskState | null>(
    () => (task && !wide ? { pill, calm } : null),
    [task, wide, pill, calm],
  )

  return (
    <div
      className={styles.shell}
      data-task={task ? 'true' : undefined}
      data-bar={bar ? 'true' : undefined}
    >
      <header className={styles.header}>
        {bar ? (
          <div className={styles.bar}>
            {barBack ? (
              <nav aria-label="رجوع">
                <Link to={barBack.to} className={styles.up} aria-label={barBack.label}>
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <path d="M6 3l5 5-5 5" />
                  </svg>
                </Link>
              </nav>
            ) : null}
            {/* The screen's own heading says it to a screen reader. */}
            <b className={styles.barTitle} aria-hidden="true">
              {bar.title}
            </b>
          </div>
        ) : null}
        {/* With a bar on the screen, the names are still what a printed page is headed by. */}
        <div className={styles.names} data-paper-only={bar ? 'true' : undefined}>
          <b className={styles.store}>{STORE_NAME}</b>
          <small className={styles.hospital}>{HOSPITAL_NAME}</small>
        </div>
        {pill}
      </header>
      <main className={styles.content}>
        {isTraining() && !(task && !wide) ? <TrainingBanner /> : null}
        {stale ? (
          <p className={styles.banner} role="alert">
            التحديث وقف، واللي قدامك ممكن يكون قديم.{' '}
            <button
              type="button"
              className={styles.bannerAction}
              onClick={() => window.location.reload()}
            >
              حمّل من جديد
            </button>
          </p>
        ) : null}
        {loading ? (
          <LoadingScreen online={online} />
        ) : (
          <ScreenBoundary resetKey={pathname}>
            {back && !bar ? <BackLink to={back.to} label={back.label} /> : null}
            <PageBarProvider value={setPage}>
              <TaskStateContext value={taskState}>
                <Outlet />
              </TaskStateContext>
            </PageBarProvider>
          </ScreenBoundary>
        )}
      </main>
      {task && !wide ? null : (
        <nav
          className={styles.nav}
          aria-label="التنقل الرئيسي"
          data-home={place === '/' ? 'true' : undefined}
        >
          {start.map((item) => (
            <Tab key={item.to} item={item} active={item.to === place} />
          ))}
          <button
            type="button"
            className={styles.fab}
            aria-label="عملية جديدة: استلام أو صرف"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={PLUS} />
            </svg>
          </button>
          {end.map((item) => (
            <Tab key={item.to} item={item} active={item.to === place} />
          ))}
          {/* Not beside a task: one job at a time, and the places are the way out of it. */}
          {task ? null : (
            <div className={styles.railActions} role="group" aria-label="عملية جديدة">
              {QUICK_ACTIONS.map((a) => (
                <Link key={a.to} to={a.to} className={styles.railAction}>
                  <NavGlyph icon={a.icon} />
                  {a.label}
                </Link>
              ))}
            </div>
          )}
        </nav>
      )}
      <BottomSheet open={sheetOpen} title="عملية جديدة" onClose={() => setSheetOpen(false)}>
        <div className={styles.sheetActions}>
          {QUICK_ACTIONS.map((a, i) => (
            <Link
              key={a.to}
              to={a.to}
              className={`${styles.sheetAction} ${i === 0 ? styles.sheetPrimary : ''}`}
              onClick={() => setSheetOpen(false)}
            >
              <NavGlyph icon={a.icon} className={styles.sheetIcon} />
              {a.label}
            </Link>
          ))}
        </div>
      </BottomSheet>
    </div>
  )
}
