import { useState } from 'react'
import {
  activeFilterCount,
  activePreset,
  DATE_PRESETS,
  isEmptyQuery,
  PRESET_LABELS,
  presetRange,
  SOURCE_KINDS,
  SOURCE_LABELS,
  toggle,
  type MovementsQuery,
} from '../../../domain/movementsView'
import { MOVEMENT_TYPE_LIST } from '../../../domain/types'
import { SearchBox } from '../../components/SearchBox'
import styles from '../Movements.module.css'
import { TypeMark } from './TypeMark'

export interface FiltersProps {
  readonly query: MovementsQuery
  readonly onChange: (query: MovementsQuery) => void
  /** Today in Cairo, `YYYY-MM-DD`: the end of every quick range. */
  readonly today: string
  /** Changes when the filters are cleared, so the search field starts empty again. */
  readonly searchKey: number
  readonly onClear: () => void
}

/**
 * Type chips and the item search are always in view; the dates and the source fold away under
 * one 48 px summary, open by itself when one of them is set.
 */
export function Filters({ query, onChange, today, searchKey, onClear }: FiltersProps) {
  const set = (patch: Partial<MovementsQuery>): void => onChange({ ...query, ...patch })
  const preset = activePreset(query, today)
  const moreOn =
    (query.from !== null || query.to !== null ? 1 : 0) + (query.sources.length > 0 ? 1 : 0)
  const [open, setOpen] = useState(moreOn > 0)
  const count = activeFilterCount(query)

  return (
    <div className={styles.filters}>
      <div className={styles.chips} role="group" aria-label="نوع الحركة">
        {MOVEMENT_TYPE_LIST.map((t) => (
          <button
            key={t}
            type="button"
            className={styles.chip}
            aria-pressed={query.types.includes(t)}
            onClick={() => set({ types: toggle(query.types, t) })}
          >
            <TypeMark type={t} />
          </button>
        ))}
      </div>

      <SearchBox
        key={searchKey}
        placeholder="اسم الصنف أو الكود"
        initialValue={query.item}
        onTextChange={(item) => set({ item })}
        onResolve={() => undefined}
      />

      <details className={styles.more} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className={styles.summary}>
          التاريخ والمصدر
          {moreOn > 0 ? <span className={styles.badgeCount}>{moreOn}</span> : null}
        </summary>

        <div className={styles.moreBody}>
          <div className={styles.chips} role="group" aria-label="فترة سريعة">
            {DATE_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className={styles.chip}
                aria-pressed={preset === p}
                onClick={() =>
                  preset === p ? set({ from: null, to: null }) : set(presetRange(p, today))
                }
              >
                {PRESET_LABELS[p]}
              </button>
            ))}
          </div>

          <div className={styles.dates}>
            <label className={styles.field}>
              <span>من يوم</span>
              <input
                type="date"
                dir="ltr"
                value={query.from ?? ''}
                max={query.to ?? undefined}
                onChange={(e) => set({ from: e.target.value === '' ? null : e.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>لحد يوم</span>
              <input
                type="date"
                dir="ltr"
                value={query.to ?? ''}
                min={query.from ?? undefined}
                onChange={(e) => set({ to: e.target.value === '' ? null : e.target.value })}
              />
            </label>
          </div>

          <div className={styles.chips} role="group" aria-label="المصدر">
            {SOURCE_KINDS.map((s) => (
              <button
                key={s}
                type="button"
                className={styles.chip}
                aria-pressed={query.sources.includes(s)}
                onClick={() => set({ sources: toggle(query.sources, s) })}
              >
                {SOURCE_LABELS[s]}
              </button>
            ))}
          </div>
        </div>
      </details>

      {isEmptyQuery(query) ? null : (
        <button type="button" className={styles.clear} onClick={onClear}>
          امسح الفلاتر ({count})
        </button>
      )}
    </div>
  )
}
