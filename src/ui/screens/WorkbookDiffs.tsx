import type { Item } from '../../domain/types'
import { countOf } from '../../domain/arabicCount'
import { FIELD_LABELS } from '../../domain/itemEdits'
import {
  pageClashes,
  pickKey,
  type FieldDiff,
  type ItemDiff,
  type Picks,
} from '../../domain/itemDiffs'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { FieldText } from './FieldText'
import { OldOrNew } from './OldOrNew'
import styles from './WorkbookDiffs.module.css'

export interface WorkbookDiffsProps {
  readonly diffs: readonly ItemDiff[]
  readonly items: readonly Item[]
  readonly picks: Picks
  readonly disabled: boolean
  readonly onPicks: (picks: Picks) => void
  /** After the import: the choices are saved by a button of their own. */
  readonly onSave: (() => void) | null
}

const keysOf = (diffs: readonly ItemDiff[]): string[] =>
  // A barcode of another item is never taken by the button that takes everything.
  diffs.flatMap((d) =>
    d.fields.filter((f) => f.heldBy === undefined).map((f) => pickKey(d.item.code, f)),
  )

function Legend({ diff }: { readonly diff: FieldDiff }) {
  if (diff.field !== 'gtins') return FIELD_LABELS[diff.field]
  if (diff.heldBy === undefined) return 'باركود زيادة في الملف (بيتضاف على الموجود)'
  return (
    <>
      باركود زيادة في الملف، وهو متسجل على الصنف <Bdi>{diff.heldBy}</Bdi>
    </>
  )
}

/**
 * Items the program already has with other details than the workbook's: the old value beside the
 * new one, and the program's stays unless the workbook's is picked.
 */
export function WorkbookDiffs(props: WorkbookDiffsProps) {
  const { diffs, items, picks, disabled, onPicks, onSave } = props
  if (diffs.length === 0) return null
  const all = keysOf(diffs)
  const taken = diffs.flatMap((d) => d.fields.filter((f) => picks.has(pickKey(d.item.code, f))))
  const clashes = pageClashes(diffs, picks, items)
  const pick = (key: string, take: boolean): void => {
    const next = new Set(picks)
    if (take) next.add(key)
    else next.delete(key)
    onPicks(next)
  }
  return (
    <section className={styles.block} aria-labelledby="diffs-title" data-testid="workbook-diffs">
      <h2 id="diffs-title" className={styles.title}>
        أصناف بياناتها مختلفة عن الملف: {countOf(diffs.length, 'item')}
      </h2>
      <p className={styles.note}>
        اللي في البرنامج هيفضل زي ما هو، إلا اللي تختار تاخده من الملف.
        {onSave ? '' : ' اختيارك بيتنفّذ مع الاستيراد.'}
      </p>
      <div className={styles.actions}>
        <Button disabled={disabled} onClick={() => onPicks(new Set(all))}>
          خد كله من الملف
        </Button>
        <Button disabled={disabled || taken.length === 0} onClick={() => onPicks(new Set())}>
          سيب كله زي ما هو
        </Button>
      </div>
      <ul className={styles.list}>
        {diffs.map((d) => (
          <li key={d.item.code} className={styles.item}>
            <p className={styles.name}>
              {d.item.nameAr} (<Bdi>{d.item.code}</Bdi>)
            </p>
            {d.fields.map((f) => {
              const key = pickKey(d.item.code, f)
              return (
                <OldOrNew
                  key={key}
                  legend={<Legend diff={f} />}
                  here={<FieldText field={f.field} value={f.here} />}
                  file={<FieldText field={f.field} value={f.file} />}
                  taken={picks.has(key)}
                  disabled={disabled}
                  onPick={(take) => pick(key, take)}
                />
              )
            })}
          </li>
        ))}
      </ul>
      {clashes.length > 0 ? (
        <ul className={styles.clash} role="alert">
          {clashes.map((c) => (
            <li key={c.code}>
              الصنف <Bdi>{c.code}</Bdi> مش هينفع ياخد صفحة <Bdi>{c.page}</Bdi>، لأنها عند الصنف{' '}
              <Bdi>{c.other}</Bdi>. غيّر اختيارك في واحد منهم.
            </li>
          ))}
        </ul>
      ) : null}
      {onSave ? (
        <Button
          disabled={disabled || taken.length === 0 || clashes.length > 0}
          onClick={onSave}
          data-testid="save-picks"
        >
          {taken.length === 0 ? 'ما اخترتش حاجة من الملف' : `سجّل اختياري (${taken.length})`}
        </Button>
      ) : null}
    </section>
  )
}
