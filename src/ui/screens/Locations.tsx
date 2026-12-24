import { useMemo, useState } from 'react'
import { useData } from '../../data/DataProvider'
import { setLocation } from '../../data/repos/items'
import { settleQuickly } from '../../data/settle'
import {
  categoriesOf,
  cleanLocation,
  compareByLocation,
  isLongLocation,
  locationsOf,
  LONG_LOCATION,
} from '../../domain/items'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { ItemName } from '../components/ItemName'
import { ItemPlace } from '../components/ItemPlace'
import { ItemThumb } from '../components/ItemThumb'
import { usePageBar } from '../components/PageBar'
import styles from './Categories.module.css'

const LIST_ID = 'locations-list'
const FAILED = 'السيرفر رفض الحفظ. لو دي أول مرة تسجّل مكان، انشر نسخة البرنامج الجديدة وجرّب تاني.'

const ALL = 'all'
const NO_PLACE = 'none'
const CATEGORY = 'category:'
const PLACE = 'place:'

function isShown(item: Item, view: string): boolean {
  if (view === NO_PLACE) return !item.location
  if (view.startsWith(CATEGORY)) return item.category === view.slice(CATEGORY.length)
  if (view.startsWith(PLACE)) return item.location === view.slice(PLACE.length)
  return true
}

export interface LocationsViewProps {
  readonly items: readonly Item[]
  /** Puts the items in the place, or in none when it is empty; false when it was refused. */
  readonly onPlace: (codes: readonly string[], location: string) => Promise<boolean>
}

/** Standing at a shelf: tick what is on it, write its name once. */
export function LocationsView({ items, onPlace }: LocationsViewProps) {
  usePageBar('أماكن الأصناف')
  const places = useMemo(() => locationsOf(items), [items])
  const missing = items.filter((i) => !i.location).length
  const [picked, setPicked] = useState<string | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The place last looked at may be gone: its last item was moved.
  const gone = picked?.startsWith(PLACE) && !places.includes(picked.slice(PLACE.length))
  const view = picked === null || gone ? (missing > 0 ? NO_PLACE : ALL) : picked
  const shown = useMemo(
    () => items.filter((i) => isShown(i, view)).sort(compareByLocation),
    [items, view],
  )
  const ticked = shown.filter((i) => chosen.has(i.code))
  const all = shown.length > 0 && ticked.length === shown.length
  const to = cleanLocation(target)
  const long = isLongLocation(target)
  const changing = ticked.filter((i) => (i.location ?? '') !== to).map((i) => i.code)

  const toggle = (code: string): void =>
    setChosen((prev) => {
      const next = new Set(prev)
      if (!next.delete(code)) next.add(code)
      return next
    })

  // Until it is saved the fields wait, so the next shelf is not mixed with this one.
  const save = async (): Promise<void> => {
    setBusy(true)
    setDone(null)
    setError(null)
    const ok = await onPlace(changing, to)
    setBusy(false)
    if (!ok) return setError(FAILED)
    setChosen(new Set())
    setTarget('')
    setDone(
      to === ''
        ? `اتشال المكان من ${changing.length} صنف.`
        : `اتسجّل ${changing.length} صنف في «${to}».`,
    )
  }

  const verb = to === '' && changing.length > 0 ? 'شيل المكان من' : 'سجّل'
  return (
    <section data-column="form" className={styles.screen} aria-labelledby="locations-title">
      <h1 data-page-title id="locations-title" className={styles.title}>
        أماكن الأصناف
      </h1>
      <p className={styles.note}>
        علّم على الأصناف اللي على الرف واكتب اسمه مرة واحدة، زي «رف 3» أو «دولاب 2». المكان بيظهر في
        الصرف، والجرد بيترتب بيه.
      </p>
      <label className={styles.field}>
        <span>اعرض</span>
        <select
          value={view}
          disabled={busy}
          onChange={(e) => {
            setPicked(e.target.value)
            setChosen(new Set())
            setDone(null)
          }}
        >
          <option value={NO_PLACE}>لسه من غير مكان ({missing})</option>
          <option value={ALL}>كل الأصناف ({items.length})</option>
          <optgroup label="الفئات">
            {categoriesOf(items).map((c) => (
              <option key={c} value={CATEGORY + c}>
                {c}
              </option>
            ))}
          </optgroup>
          {places.length > 0 ? (
            <optgroup label="الأماكن">
              {places.map((p) => (
                <option key={p} value={PLACE + p}>
                  {p}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      {shown.length === 0 ? (
        <p className={styles.note}>مفيش أصناف هنا.</p>
      ) : (
        <label className={styles.row}>
          <input
            type="checkbox"
            checked={all}
            disabled={busy}
            onChange={() => setChosen(all ? new Set() : new Set(shown.map((i) => i.code)))}
          />
          <b>علّم على الكل ({shown.length})</b>
        </label>
      )}
      <ul className={styles.list} aria-label="الأصناف">
        {shown.map((i) => (
          <li key={i.code}>
            <label className={styles.row}>
              <input
                type="checkbox"
                checked={chosen.has(i.code)}
                disabled={busy}
                onChange={() => toggle(i.code)}
              />
              <ItemThumb code={i.code} size="sm" keepPlace />
              <span>
                <b>
                  <ItemName item={i} />
                </b>
                <small>
                  ص <Bdi>{i.page}</Bdi> · <Bdi>{i.code}</Bdi>
                  {i.active ? '' : ' · موقوف'}
                  <ItemPlace item={i} />
                </small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className={styles.bar}>
        {error || long ? (
          <p className={styles.error} role="alert">
            {long ? LONG_LOCATION : error}
          </p>
        ) : null}
        {done ? (
          <p className={styles.done} role="status">
            {done}
          </p>
        ) : null}
        <label className={styles.field}>
          <span>المكان</span>
          <input
            type="text"
            list={LIST_ID}
            autoComplete="off"
            placeholder="رف 3"
            value={target}
            disabled={busy}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        <datalist id={LIST_ID}>
          {places.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <Button
          variant="primary"
          disabled={changing.length === 0 || long || busy}
          onClick={() => void save()}
        >
          {busy ? 'بيحفظ...' : changing.length === 0 ? verb : `${verb} ${changing.length} صنف`}
        </Button>
      </div>
    </section>
  )
}

/** The route `/items/locations`. */
export function Locations() {
  const { items, stored } = useData()
  return (
    <LocationsView
      items={items}
      onPlace={async (codes, location) => {
        const placed = stored.items.filter((i) => codes.includes(i.code))
        return (await settleQuickly(setLocation(placed, location))) !== 'failed'
      }}
    />
  )
}
