import { useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router'
import { toMillis } from '../../data/convert'
import { useData } from '../../data/DataProvider'
import { getItemEdits } from '../../data/itemEdits'
import { itemEditSender, saveItem } from '../../data/repos/items'
import {
  FIELD_LABELS,
  needsChoice,
  resolveField,
  takenKey,
  valueOf,
  type EditField,
  type FieldValue,
  type HeldChange,
  type HeldEdit,
  type HeldNew,
} from '../../domain/itemEdits'
import { suggestItemCode, suggestPage } from '../../domain/items'
import { formatMoney } from '../../domain/money'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import styles from './ItemClashes.module.css'
import panel from './OpenDrafts.module.css'

function shownValue(field: EditField, value: FieldValue): ReactNode {
  if (field === 'active') return value ? 'شغال' : 'موقوف'
  if (value === null || value === '') return 'فاضي'
  if (field === 'priceMinor') return <Bdi>{formatMoney(Number(value))}</Bdi>
  return <Bdi>{String(value)}</Bdi>
}

/** One item whose fields were changed on both devices. The server's value is in use meanwhile. */
function Changed({ held, item }: { readonly held: HeldChange; readonly item: Item }) {
  const store = getItemEdits()
  const pick = (field: EditField, who: 'mine' | 'theirs'): void => {
    store.update(
      item.code,
      (now) => now && resolveField(now, field, who, valueOf(item, field), Date.now()),
    )
    itemEditSender.flush()
  }
  const open = (Object.keys(FIELD_LABELS) as EditField[]).filter((f) => held.fields[f]?.clash)
  return open.map((f) => (
    <div key={f} className={styles.field} role="group" aria-label={FIELD_LABELS[f]}>
      <p className={styles.text}>
        {FIELD_LABELS[f]}: إنت كتبت <b>{shownValue(f, held.fields[f]?.to ?? null)}</b>، والجهاز
        التاني كتب <b>{shownValue(f, valueOf(item, f))}</b>.
      </p>
      <div className={styles.choices}>
        <Button onClick={() => pick(f, 'mine')}>خلّي اللي كتبته</Button>
        <Button onClick={() => pick(f, 'theirs')}>سيب بتاع الجهاز التاني</Button>
      </div>
    </div>
  ))
}

/** An item made here under a code that another device had already given to another item. */
function Taken({ held }: { readonly held: HeldNew }) {
  const { stored, movements } = useData()
  const { code } = held.item
  const next = suggestItemCode(stored.items, held.item.category)
  const moved = movements.some((m) => m.itemCode === code && toMillis(m.postedAt) >= held.at)
  const letGo = (): void => getItemEdits().update(takenKey(code), () => null)
  const recode = (): void => {
    const taken = stored.items.some((i) => i.page === held.item.page)
    const page = taken ? suggestPage(stored.items) : held.item.page
    // Held under its new code first: closing the app in between must not lose it.
    void saveItem({ ...held.item, code: next, page }).catch(() => undefined)
    letGo()
  }
  return (
    <div className={styles.field}>
      <p className={styles.text}>
        إنت عملت صنف جديد «{held.item.nameAr}» بنفس الكود، فصنفك لسه ما اتسجلش.
      </p>
      {moved ? (
        <p className={styles.text}>
          فيه حركات اتسجلت على الكود ده بعدها. لو كانت لصنفك، افتح الصنف وراجعها.
        </p>
      ) : null}
      <div className={styles.choices}>
        <Button onClick={recode}>
          سجّل صنفي بكود <Bdi>{next}</Bdi>
        </Button>
        <Button onClick={letGo}>مش محتاج صنفي</Button>
      </div>
    </div>
  )
}

/**
 * What both devices changed in one item while they were apart. Neither edit is dropped until a
 * person picks: `only` narrows it to one item, on its card.
 */
export function ItemClashes({ only }: { readonly only?: string }) {
  const { stored } = useData()
  const store = getItemEdits()
  const held = useSyncExternalStore(store.subscribe, store.getState)
  const asked = Object.entries(held).filter(([, h]) => needsChoice(h))
  if (asked.length === 0) return null
  const byCode = new Map(stored.items.map((i) => [i.code, i]))
  const open = asked.flatMap(([key, h]): [Item, HeldEdit][] => {
    const code = h.kind === 'new' ? h.item.code : key
    const item = byCode.get(code)
    return item && (only === undefined || only === code) ? [[item, h]] : []
  })
  if (open.length === 0) return null
  return (
    <section className={panel.warning} aria-labelledby="item-clashes" data-testid="item-clashes">
      <h2 id="item-clashes" className={panel.title}>
        صنف اتعدّل من الجهازين
      </h2>
      <p className={panel.hint}>
        الجهاز التاني غيّر نفس البيانات قبل ما تعديلك يوصل. اللي شغال دلوقتي هو بتاع الجهاز التاني،
        وتعديلك محفوظ هنا لحد ما تختار.
      </p>
      {open.map(([item, h]) => (
        <div key={`${h.kind} ${item.code}`} className={styles.item}>
          <p className={styles.name}>
            {only === undefined ? (
              <Link to={`/items/${item.code}`}>
                {item.nameAr} (<Bdi>{item.code}</Bdi>)
              </Link>
            ) : (
              item.nameAr
            )}
          </p>
          {h.kind === 'new' ? <Taken held={h} /> : <Changed held={h} item={item} />}
        </div>
      ))}
    </section>
  )
}
