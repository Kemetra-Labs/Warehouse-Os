import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useData, type DataStatus } from '../../data/DataProvider'
import { HOSPITAL_NAME, STORE_NAME } from '../../app/nav'
import { cairoToday, toMillis } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import {
  buildMovementViews,
  EMPTY_QUERY,
  filterMovementViews,
  movementTotals,
  paramsFromQuery,
  queryFromParams,
  type MovementsQuery,
  type MovementView,
} from '../../domain/movementsView'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { DocumentTabs } from './DocumentTabs'
import styles from './Movements.module.css'
import { Filters } from './movements/Filters'
import { MovementCard, MovementTableRow } from './movements/rows'
import { usePrinting } from './movements/usePrinting'
import { useCairoToday } from '../useCairoToday'
import { usePrintedAt } from './usePrintedAt'
import { useWide } from './movements/useWide'
import { useWindowedRows } from './movements/windowing'
import { usePageBar } from '../components/PageBar'

/** A first guess at a row's height, before it is measured. */
const CARD_ESTIMATE = 112
const ROW_ESTIMATE = 64

function Totals({ views }: { readonly views: readonly MovementView[] }) {
  const t = movementTotals(views)
  return (
    <dl className={styles.totals} aria-label="إجمالي الحركات الظاهرة" aria-live="polite">
      <div>
        <dt>حركة</dt>
        <dd>
          <Bdi>{t.count}</Bdi>
        </dd>
      </div>
      <div>
        <dt>داخل</dt>
        <dd>
          <Bdi>{`+${t.inQty}`}</Bdi>
        </dd>
      </div>
      <div>
        <dt>خارج</dt>
        <dd>
          <Bdi>{t.outQty === 0 ? '0' : `-${t.outQty}`}</Bdi>
        </dd>
      </div>
      <div>
        <dt>صافي القيمة</dt>
        <dd>
          <Bdi>{formatMoney(t.valueMinor)}</Bdi>
        </dd>
      </div>
    </dl>
  )
}

/**
 * The windowing spacers are measured geometry, not design values: they are handed to CSS as
 * custom properties (`--pad-start`, `--pad-end`) on the list element, never as inline styles.
 */
function useSpacerRef<T extends HTMLElement>(
  attach: (el: T | null) => void,
  padStart: number,
  padEnd: number,
): (el: T | null) => void {
  const host = useRef<T | null>(null)
  useLayoutEffect(() => {
    host.current?.style.setProperty('--pad-start', `${padStart}px`)
    host.current?.style.setProperty('--pad-end', `${padEnd}px`)
  }, [padStart, padEnd])
  return useCallback(
    (el: T | null) => {
      host.current = el
      attach(el)
    },
    [attach],
  )
}

function CardList({ views }: { readonly views: readonly MovementView[] }) {
  const keys = useMemo(() => views.map((v) => v.id), [views])
  const { attachList, measureRow, start, end, padStart, padEnd } =
    useWindowedRows<HTMLUListElement>(keys, CARD_ESTIMATE)
  const listRef = useSpacerRef(attachList, padStart, padEnd)
  return (
    <ul ref={listRef} className={styles.list} aria-label="الحركات">
      {views.slice(start, end).map((v, k) => (
        <MovementCard
          key={v.id}
          view={v}
          position={start + k + 1}
          size={views.length}
          measureRow={measureRow}
        />
      ))}
    </ul>
  )
}

const COLUMNS = ['النوع', 'الصنف', 'الكمية', 'التاريخ', 'المستند', 'السعر', 'القيمة'] as const

function Table({
  views,
  onOpen,
}: {
  readonly views: readonly MovementView[]
  readonly onOpen: (link: string) => void
}) {
  const keys = useMemo(() => views.map((v) => v.id), [views])
  const { attachList, measureRow, start, end, padStart, padEnd } =
    useWindowedRows<HTMLTableSectionElement>(keys, ROW_ESTIMATE)
  const bodyRef = useSpacerRef(attachList, padStart, padEnd)
  return (
    <table className={styles.table} aria-label="الحركات" aria-rowcount={views.length + 1}>
      <thead>
        <tr aria-rowindex={1}>
          {COLUMNS.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {padStart > 0 ? (
          <tr aria-hidden="true" className={`${styles.spacer} ${styles.spacerStart}`}>
            <td colSpan={COLUMNS.length} />
          </tr>
        ) : null}
        {views.slice(start, end).map((v, k) => (
          <MovementTableRow
            key={v.id}
            view={v}
            rowIndex={start + k + 2}
            measureRow={measureRow}
            onOpen={onOpen}
          />
        ))}
        {padEnd > 0 ? (
          <tr aria-hidden="true" className={`${styles.spacer} ${styles.spacerEnd}`}>
            <td colSpan={COLUMNS.length} />
          </tr>
        ) : null}
      </tbody>
    </table>
  )
}

export interface MovementsViewProps {
  readonly status: DataStatus
  /** Every movement, newest first (`buildMovementViews`). */
  readonly views: readonly MovementView[]
  readonly query: MovementsQuery
  readonly onQueryChange: (query: MovementsQuery) => void
  readonly onOpen: (link: string) => void
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  /** Wide screens get a table; phones a windowed list. */
  readonly wide: boolean
}

/** The line at the head of the paper: whose store, and the day it was printed. */
function PaperStore() {
  const printedAt = usePrintedAt()
  return (
    <p className={styles.paperStore}>
      {STORE_NAME} · {HOSPITAL_NAME} · طُبع بتاريخ {formatDay(cairoToday(printedAt))}
    </p>
  )
}

/** The ledger (الحركات): every movement, the filters, the totals of what is shown. */
export function MovementsView({
  status,
  views,
  query,
  onQueryChange,
  onOpen,
  today,
  wide,
}: MovementsViewProps) {
  usePageBar('حركات الأصناف')
  const shown = useMemo(() => filterMovementViews(views, query), [views, query])
  const [searchKey, setSearchKey] = useState(0)
  const clear = (): void => {
    onQueryChange(EMPTY_QUERY)
    setSearchKey((k) => k + 1)
  }

  let body
  if (status === 'loading') {
    body = <p className={styles.empty}>جاري التحميل...</p>
  } else if (views.length === 0) {
    body = (
      <div className={styles.empty} data-testid="movements-empty">
        <p>لسه مفيش ولا حركة في الدفتر.</p>
        <p>
          أول ما <Link to="/receive">تستلم طلبية</Link> أو <Link to="/issue">تصرف لمندوب</Link>{' '}
          هتلاقيها هنا. وعندك ملف إكسيل قديم؟ <Link to="/import">استورده</Link>.
        </p>
      </div>
    )
  } else if (shown.length === 0) {
    body = (
      <div className={styles.empty} data-testid="movements-none">
        <p>مفيش حركات بالشروط دي.</p>
        <Button onClick={clear}>امسح الفلاتر وشوف الكل</Button>
      </div>
    )
  } else {
    body = wide ? <Table views={shown} onOpen={onOpen} /> : <CardList views={shown} />
  }

  return (
    <section
      data-column="desk"
      className={styles.screen}
      aria-labelledby="movements-title"
      data-wide={wide || undefined}
      data-report
    >
      <PaperStore />
      <header className={styles.head}>
        <h1 data-page-title id="movements-title" className={styles.title}>
          حركات الأصناف
        </h1>
        {views.length > 0 ? (
          <p className={styles.count}>
            <Bdi>{shown.length}</Bdi> من <Bdi>{views.length}</Bdi>
          </p>
        ) : null}
      </header>

      <DocumentTabs current="movements" />

      {views.length > 0 ? (
        <>
          <Filters
            query={query}
            onChange={onQueryChange}
            today={today}
            searchKey={searchKey}
            onClear={clear}
          />
          <Totals views={shown} />
        </>
      ) : null}

      {body}
    </section>
  )
}

/**
 * The screen. The filters live in the address (`?type=صرف&item=SCR-01&from=…&to=…&source=…`),
 * so a link from another screen opens the ledger already narrowed, and coming back from a
 * document lands on the same list.
 */
export function Movements() {
  const { status, movements, items, receipts, issueBatches, counts } = useData()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const wide = useWide()
  // A sheet of paper is narrower than the laptop, but it takes the table all the same.
  const printing = usePrinting()
  const query = useMemo(() => queryFromParams(params), [params])
  const views = useMemo(
    () =>
      buildMovementViews(movements, { items, receipts, issueBatches, counts, millisOf: toMillis }),
    [movements, items, receipts, issueBatches, counts],
  )
  const today = useCairoToday()
  return (
    <MovementsView
      status={status}
      views={views}
      query={query}
      onQueryChange={(next) => setParams(paramsFromQuery(next), { replace: true })}
      onOpen={(link) => void navigate(link)}
      today={today}
      wide={wide || printing}
    />
  )
}

export default Movements
