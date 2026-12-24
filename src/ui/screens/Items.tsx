import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import type { ItemRow as LedgerRow } from '../../data/deriveLedger'
import { usePhotos } from '../../data/PhotosProvider'
import { useLedger } from '../../data/useLedger'
import {
  categorySummaries,
  filterCounts,
  filterItems,
  nextSort,
  parseSort,
  sortRows,
  sortText,
  type ItemListFilter,
  type ListQuery,
} from '../../domain/items'
import { BottomSheet } from '../components/BottomSheet'
import { CategoryTiles } from '../components/CategoryTiles'
import { ItemRow } from '../components/ItemRow'
import { SearchBox } from '../components/SearchBox'
import styles from './Items.module.css'
import { ItemsTable } from './ItemsTable'
import { useWide } from './movements/useWide'
import { usePageBar } from '../components/PageBar'

const FILTERS: readonly { readonly id: ItemListFilter; readonly label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'out', label: 'نافد' },
  { id: 'reorder', label: 'تحتاج طلب' },
  { id: 'pending', label: 'تسويات' },
  { id: 'nophoto', label: 'من غير صورة' },
  { id: 'inactive', label: 'موقوفة' },
]

const FILTER_IDS = new Set<string>(FILTERS.map((f) => f.id))

/** The two filters that are states: a solid tile of their colour when there are some, hollow at zero. */
const FILTER_TONES: Readonly<Partial<Record<ItemListFilter, 'short' | 'attn'>>> = {
  out: 'short',
  reorder: 'attn',
}

export interface ItemsViewProps {
  readonly rows: readonly LedgerRow[]
  readonly query: ListQuery
  readonly onQueryChange: (query: ListQuery) => void
  readonly onOpen: (itemCode: string) => void
}

/**
 * The items list: search, the status filters, the categories, then one row per item (US4). On a
 * laptop the rows are a table whose headings sort.
 */
export function ItemsView({
  rows: ledgerRows,
  query: asked,
  onQueryChange,
  onOpen,
}: ItemsViewProps) {
  usePageBar('الأصناف')
  const wide = useWide()
  const [picking, setPicking] = useState(false)
  const { photos, loaded } = usePhotos()
  // Which items lack a photo is not known until the photos are: the list is whole until then.
  const query: ListQuery = useMemo(
    () => (asked.filter === 'nophoto' && !loaded ? { ...asked, filter: 'all' } : asked),
    [asked, loaded],
  )
  const rows = useMemo(
    () =>
      loaded ? ledgerRows.map((r) => ({ ...r, hasPhoto: photos.has(r.item.code) })) : ledgerRows,
    [ledgerRows, photos, loaded],
  )
  const filters = loaded ? FILTERS : FILTERS.filter((f) => f.id !== 'nophoto')
  const sort = wide ? (query.sort ?? null) : null
  const shown = useMemo(() => sortRows(filterItems(rows, query), sort), [rows, query, sort])
  const counts = useMemo(() => filterCounts(rows), [rows])
  const categories = useMemo(
    () => categorySummaries(rows, query.filter !== 'inactive'),
    [rows, query.filter],
  )

  const head = (
    <header className={styles.head}>
      <h1 data-page-title id="items-title" className={styles.title}>
        الأصناف
      </h1>
      <p className={styles.count} aria-live="polite">
        {rows.length === 0 ? null : `${shown.length} صنف`}
      </p>
      <Link to="/items/new" className={styles.add}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M8 3v10M3 8h10" />
        </svg>
        إضافة صنف
      </Link>
    </header>
  )
  const pick =
    categories.length === 0 ? null : (
      <button
        type="button"
        className={styles.pick}
        aria-haspopup="dialog"
        aria-expanded={picking}
        onClick={() => setPicking(true)}
      >
        {query.category ?? 'الفئات'}
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
    )
  const tiles = (
    <CategoryTiles
      categories={categories}
      chosen={query.category}
      onChoose={(category) => {
        setPicking(false)
        onQueryChange({ ...query, category })
      }}
    />
  )
  const allCategories =
    query.category === null ? null : (
      <button
        type="button"
        onClick={() => {
          setPicking(false)
          onQueryChange({ ...query, category: null })
        }}
      >
        كل الفئات
      </button>
    )

  return (
    <section className={styles.screen} aria-labelledby="items-title">
      {wide ? head : null}

      <div className={styles.search}>
        <SearchBox
          initialValue={query.text}
          onTextChange={(text) => onQueryChange({ ...query, text })}
          onResolve={() => undefined}
        />
      </div>

      <div className={styles.chips} role="group" aria-label="فلتر الأصناف">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className={styles.chip}
            data-tone={counts[f.id] > 0 ? FILTER_TONES[f.id] : undefined}
            data-zero={counts[f.id] === 0 && FILTER_TONES[f.id] !== undefined ? 'true' : undefined}
            aria-pressed={query.filter === f.id}
            onClick={() => onQueryChange({ ...query, filter: f.id })}
          >
            {f.label} <b>{counts[f.id]}</b>
          </button>
        ))}
      </div>

      {wide && categories.length > 0 && (query.text.trim() === '' || query.category !== null) ? (
        <div className={styles.categories}>
          <div className={styles.categoriesHead}>
            <h2>الفئات</h2>
            {allCategories}
            <Link to="/items/categories">نظّم الفئات</Link>
            <Link to="/items/locations">أماكن الأصناف</Link>
          </div>
          {tiles}
        </div>
      ) : null}
      {wide ? null : (
        <BottomSheet open={picking} title="الفئات" onClose={() => setPicking(false)}>
          <div className={`${styles.categories} ${styles.sheet}`}>
            <div className={styles.categoriesHead}>
              <Link to="/items/categories">نظّم الفئات</Link>
              <Link to="/items/locations">أماكن الأصناف</Link>
              {allCategories}
            </div>
            {tiles}
          </div>
        </BottomSheet>
      )}
      {wide ? null : (
        <div className={styles.under}>
          {pick}
          {head}
        </div>
      )}

      {rows.length === 0 ? (
        <p className={styles.note}>
          المخزن لسه فاضي. <Link to="/import">استورد ملف الإكسيل</Link> أو أضف صنف.
        </p>
      ) : null}

      {wide && shown.length > 0 ? (
        <ItemsTable
          rows={shown}
          caption="الأصناف"
          onOpen={onOpen}
          sort={sort}
          onSort={(key) => onQueryChange({ ...query, sort: nextSort(sort, key) })}
        />
      ) : null}
      {wide ? null : (
        <ul className={styles.list} aria-label="الأصناف">
          {shown.map((r) => (
            <li key={r.item.code}>
              <ItemRow row={r} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && shown.length === 0 ? (
        <p className={styles.note}>مفيش أصناف بالشروط دي.</p>
      ) : null}
    </section>
  )
}

function queryFrom(params: URLSearchParams): ListQuery {
  const filter = params.get('filter') ?? 'all'
  return {
    filter: FILTER_IDS.has(filter) ? (filter as ItemListFilter) : 'all',
    category: params.get('cat'),
    text: params.get('q') ?? '',
    sort: parseSort(params.get('sort')),
  }
}

function paramsFrom(query: ListQuery): Record<string, string> {
  return {
    ...(query.filter === 'all' ? {} : { filter: query.filter }),
    ...(query.category === null ? {} : { cat: query.category }),
    ...(query.text === '' ? {} : { q: query.text }),
    ...(query.sort ? { sort: sortText(query.sort) } : {}),
  }
}

/**
 * The screen. The search, filter and category live in the address, so coming back from an
 * item's card lands on the same list.
 */
export function Items() {
  const { rows } = useLedger()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => queryFrom(params), [params])
  return (
    <ItemsView
      rows={rows}
      query={query}
      onQueryChange={(next) => setParams(paramsFrom(next), { replace: true })}
      onOpen={(code) => void navigate(`/items/${code}`)}
    />
  )
}
