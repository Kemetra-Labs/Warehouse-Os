import { useMemo, useState } from 'react'
import { useData } from '../../data/DataProvider'
import { setCategory } from '../../data/repos/items'
import { settleQuickly } from '../../data/settle'
import { useLedger } from '../../data/useLedger'
import { categoriesOf } from '../../domain/items'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { ItemName } from '../components/ItemName'
import { ItemThumb } from '../components/ItemThumb'
import styles from './Categories.module.css'
import { usePageBar } from '../components/PageBar'

const LIST_ID = 'categories-list'
const FAILED = 'السيرفر رفض النقل. جرّب تاني.'

export interface CategoriesViewProps {
  readonly items: readonly Item[]
  /** The categories an open stock count covers: their items stay put until it is posted. */
  readonly counting: ReadonlySet<string>
  /** False until the open counts are known: nothing moves before that. */
  readonly countsKnown?: boolean
  /** Puts the items in the category; false when it was refused. */
  readonly onMove: (codes: readonly string[], category: string) => Promise<boolean>
}

/**
 * Sorting the items into categories. A category is only a name its items share, so choosing items and
 * moving them does it all: a new name makes a category, moving every item renames or merges one.
 */
export function CategoriesView({
  items,
  counting,
  countsKnown = true,
  onMove,
}: CategoriesViewProps) {
  usePageBar('تنظيم الفئات')
  const categories = useMemo(() => categoriesOf(items), [items])
  const [picked, setPicked] = useState<string | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The category last worked on may be gone: its last item was moved.
  const from = picked !== null && categories.includes(picked) ? picked : (categories[0] ?? '')
  const shown = useMemo(
    () => items.filter((i) => i.category === from).sort((a, b) => a.page - b.page),
    [items, from],
  )
  const codes = shown.filter((i) => chosen.has(i.code)).map((i) => i.code)
  const all = codes.length === shown.length
  const to = target.trim()
  const blocked = [from, to].find((c) => counting.has(c))
  const ready = countsKnown && codes.length > 0 && to !== '' && to !== from && blocked === undefined

  const toggle = (code: string): void =>
    setChosen((prev) => {
      const next = new Set(prev)
      if (!next.delete(code)) next.add(code)
      return next
    })

  const move = async (): Promise<void> => {
    setBusy(true)
    setDone(null)
    setError(null)
    const ok = await onMove(codes, to)
    setBusy(false)
    if (!ok) return setError(FAILED)
    setDone(`اتنقل ${codes.length} صنف لفئة «${to}».`)
    setChosen(new Set())
    setTarget('')
  }

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="categories-title">
      <h1 data-page-title id="categories-title" className={styles.title}>
        تنظيم الفئات
      </h1>
      <p className={styles.note}>
        علّم على الأصناف واكتب الفئة اللي هتتنقل لها. اسم جديد بيعمل فئة جديدة، ولو نقلت كل الأصناف
        يبقى غيّرت اسم الفئة أو دمجتها. البدايل في الصرف بتتقترح من نفس الفئة.
      </p>
      <label className={styles.field}>
        <span>الفئة</span>
        <select
          value={from}
          onChange={(e) => {
            setPicked(e.target.value)
            setChosen(new Set())
            setDone(null)
          }}
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.row}>
        <input
          type="checkbox"
          checked={all && shown.length > 0}
          onChange={() => setChosen(all ? new Set() : new Set(shown.map((i) => i.code)))}
        />
        <b>كل الأصناف ({shown.length})</b>
      </label>
      <ul className={styles.list} aria-label="أصناف الفئة">
        {shown.map((i) => (
          <li key={i.code}>
            <label className={styles.row}>
              <input type="checkbox" checked={chosen.has(i.code)} onChange={() => toggle(i.code)} />
              <ItemThumb code={i.code} size="sm" keepPlace />
              <span>
                <b>
                  <ItemName item={i} />
                </b>
                <small>
                  ص <Bdi>{i.page}</Bdi> · <Bdi>{i.code}</Bdi>
                  {i.active ? '' : ' · موقوف'}
                </small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className={styles.bar}>
        {blocked !== undefined ? (
          <p className={styles.error} role="alert">
            فيه جرد مفتوح على «{blocked}». اعتمده أو امسحه الأول.
          </p>
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {done ? (
          <p className={styles.done} role="status">
            {done}
          </p>
        ) : null}
        <label className={styles.field}>
          <span>انقل لفئة</span>
          <input
            type="text"
            list={LIST_ID}
            autoComplete="off"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        <datalist id={LIST_ID}>
          {categories
            .filter((c) => c !== from)
            .map((c) => (
              <option key={c} value={c} />
            ))}
        </datalist>
        <Button variant="primary" disabled={!ready || busy} onClick={() => void move()}>
          {busy ? 'بينقل...' : codes.length === 0 ? 'انقل' : `انقل ${codes.length} صنف`}
        </Button>
      </div>
    </section>
  )
}

/** The route `/items/categories`. */
export function Categories() {
  const { counts, issueBatchesLoaded, stored } = useData()
  const { rows } = useLedger()
  const items = useMemo(() => rows.map((r) => r.item), [rows])
  const counting = useMemo(
    () => new Set(counts.filter((c) => c.status === 'draft' && c.scope !== '').map((c) => c.scope)),
    [counts],
  )
  return (
    <CategoriesView
      items={items}
      counting={counting}
      countsKnown={issueBatchesLoaded}
      onMove={async (codes, category) => {
        const moved = stored.items.filter((i) => codes.includes(i.code))
        return (await settleQuickly(setCategory(moved, category))) !== 'failed'
      }}
    />
  )
}
