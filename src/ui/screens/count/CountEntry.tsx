import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ItemRow } from '../../../data/deriveLedger'
import { isCounted, type CountDraft } from '../../../domain/count'
import { interpretScan } from '../../../domain/receiveScan'
import { classify, isReaderText, resolve } from '../../../domain/search'
import { itemLabel } from '../../../domain/itemLabel'
import type { Item } from '../../../domain/types'
import { Scanner } from '../../../scan/Scanner'
import type { ScanCode, ScanFeedback, ScanSource } from '../../../scan/types'
import { Bdi } from '../../components/Bdi'
import { Button } from '../../components/Button'
import { ItemPlace } from '../../components/ItemPlace'
import { ItemName } from '../../components/ItemName'
import { replaceOnType } from '../../components/replaceOnType'
import styles from './Count.module.css'
import { CountField } from './CountField'

export interface CountEntryProps {
  readonly draft: CountDraft
  /** The items this count covers. */
  readonly rows: readonly ItemRow[]
  readonly scanSource?: ScanSource
  /** Draws the task's bar with the search and the camera docked in it, in reach on a long list. */
  readonly bar: (docked: ReactNode) => ReactNode
  readonly onCount: (itemCode: string, qty: number | null) => void
  readonly onReview: () => void
  readonly onDelete: () => void
}

/** What the shelf label says: the page, the name with its size, the code and the place. */
function ItemText({ item }: { readonly item: Item }) {
  return (
    <>
      <span className={styles.page}>
        <small>ص</small>
        {item.page}
      </span>
      <span className={styles.itemText}>
        <b>
          <ItemName item={item} />
        </b>
        <small>
          <Bdi>{item.code}</Bdi>
          <ItemPlace item={item} />
        </small>
      </span>
    </>
  )
}

type Filter = 'all' | 'left'

/**
 * Counting: every item of the scope with an empty field. The book balance is not shown here on
 * purpose, so the hand counts what is on the shelf and not what it is told to find.
 */
export function CountEntry(props: CountEntryProps) {
  const { draft, rows, onCount } = props
  const [query, setQuery] = useState('')
  const [camera, setCamera] = useState<'off' | 'on' | 'none'>('off')
  const [notice, setNotice] = useState<string | null>(null)
  /** The item the camera read last, on a card of its own while the camera is on. */
  const [last, setLast] = useState<string | null>(null)
  const [bad, setBad] = useState<ReadonlyMap<string, string>>(new Map())
  const [refused, setRefused] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // "لسه" keeps the items that were left when it was pressed: a row must not vanish as it is typed.
  const [left, setLeft] = useState<ReadonlySet<string> | null>(null)
  const filter: Filter = left === null ? 'all' : 'left'

  const counts = useMemo(
    () => new Map(draft.lines.filter(isCounted).map((l) => [l.itemCode, l.countedQty])),
    [draft.lines],
  )
  const done = rows.filter((r) => counts.has(r.item.code)).length
  const items = useMemo(() => rows.map((r) => r.item), [rows])
  const shown = useMemo(() => {
    const found =
      query.trim() === '' ? null : new Set(resolve(items, classify(query)).map((i) => i.code))
    return rows.filter(
      (r) => (found === null || found.has(r.item.code)) && (left === null || left.has(r.item.code)),
    )
  }, [rows, items, query, left])

  const mark = (code: string, text: string | null): void => {
    if (text === null && !bad.has(code)) return
    const next = new Map(bad)
    if (text === null) next.delete(code)
    else {
      next.set(code, text)
      // "1,200" passes through "1": what is not a number yet leaves nothing counted behind it.
      if (counts.has(code)) onCount(code, null)
    }
    setBad(next)
    if (next.size === 0) setRefused(false)
  }
  const commit = (code: string, qty: number | null): void => {
    mark(code, null)
    if (qty !== (counts.get(code) ?? null)) onCount(code, qty)
  }

  const card = useRef<HTMLDivElement>(null)
  const onCode = (code: ScanCode): ScanFeedback => {
    // A number is being typed on the card: a read now would swap the item under the keys.
    if (card.current?.contains(document.activeElement)) {
      setNotice('خلّص كتابة العدد الأول (Enter أو المس برّه الخانة) وبعدين اقرا الصنف.')
      return 'blocked'
    }
    const hit = interpretScan(items, code)
    if (hit.kind !== 'item') {
      setLast(null)
      setNotice('الباركود ده مش لصنف في الجرد ده. دوّر على الصنف واكتب العدد.')
      return 'unknown'
    }
    const next = (counts.get(hit.item.code) ?? 0) + 1
    commit(hit.item.code, next)
    setNotice(null)
    setLast(hit.item.code)
    return 'known'
  }
  /** Refused text is shown, wherever the search or the filter had put it. */
  const review = (): void => {
    if (bad.size === 0) return props.onReview()
    setRefused(true)
    setQuery('')
    setLeft(null)
    setAttempt(attempt + 1)
  }
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (attempt > 0) list.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [attempt])

  const read = camera === 'on' ? rows.find((r) => r.item.code === last)?.item : undefined
  const docked = (
    <>
      <div className={styles.tools}>
        <input
          className={styles.search}
          type="search"
          dir="auto"
          autoComplete="off"
          aria-label="بحث في الجرد"
          placeholder="رقم الصفحة أو الكود أو الاسم"
          value={query}
          enterKeyHint="search"
          onFocus={replaceOnType}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (query.trim() === '') return
            // A handheld reader types a code and Enter: the next one must not land in a count.
            if (isReaderText(classify(query))) return e.currentTarget.select()
            // To the item that was asked for. With none found, what was typed stays to be put right.
            list.current?.querySelector('input')?.focus()
          }}
        />
        {camera === 'none' ? null : (
          <Button
            onClick={() => {
              setCamera(camera === 'on' ? 'off' : 'on')
              setNotice(null)
              setLast(null)
            }}
          >
            {camera === 'on' ? 'اقفل الكاميرا' : 'عدّ بالكاميرا'}
          </Button>
        )}
      </div>
      {camera === 'on' ? (
        <div className={styles.camera}>
          <Scanner
            fill
            source={props.scanSource}
            onCode={onCode}
            onUnavailable={() => setCamera('none')}
          />
        </div>
      ) : null}
      <p className={styles.sr} role="status">
        {/* A cleared count says nothing: 0 is only for a 0 that was typed. */}
        {read && counts.has(read.code) ? `${itemLabel(read)}: ${counts.get(read.code)}` : ''}
      </p>
      {read ? (
        <div ref={card} key={read.code} className={styles.last} data-testid="last-read">
          <ItemText item={read} />
          <CountField
            name={itemLabel(read)}
            label={`صلّح عدد آخر صنف اتقرا: ${itemLabel(read)}`}
            value={counts.get(read.code) ?? null}
            invalid={bad.get(read.code) ?? null}
            onCommit={(qty) => commit(read.code, qty)}
            onInvalid={(text) => mark(read.code, text)}
          />
        </div>
      ) : null}
      {notice ? (
        <p className={styles.notice} role="status" data-testid="notice">
          {notice}
        </p>
      ) : null}
    </>
  )

  return (
    <>
      {props.bar(docked)}
      {camera === 'none' ? (
        <p className={styles.note}>الكاميرا مش شغالة. دوّر على الصنف واكتب العدد.</p>
      ) : null}
      <div className={styles.progress}>
        <p data-testid="count-progress">
          اتعدّ <b>{done}</b> من {rows.length}
        </p>
        <progress value={done} max={Math.max(1, rows.length)} aria-label="اللي اتعدّ" />
      </div>
      <div className={styles.chips} role="group" aria-label="عرض الأصناف">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setLeft(null)}>
          الكل
        </button>
        <button
          type="button"
          aria-pressed={filter === 'left'}
          onClick={() =>
            setLeft(
              new Set(rows.map((r) => r.item.code).filter((c) => !counts.has(c) || bad.has(c))),
            )
          }
        >
          لسه ما اتعدّش
        </button>
      </div>
      <ul ref={list} className={styles.items} aria-label="أصناف الجرد">
        {shown.map(({ item }) => (
          <li key={item.code} data-counted={counts.has(item.code) ? 'true' : undefined}>
            <ItemText item={item} />
            <CountField
              name={itemLabel(item)}
              value={counts.get(item.code) ?? null}
              invalid={bad.get(item.code) ?? null}
              onCommit={(qty) => commit(item.code, qty)}
              onInvalid={(text) => mark(item.code, text)}
            />
          </li>
        ))}
      </ul>
      {shown.length === 0 ? <p className={styles.note}>مفيش أصناف هنا.</p> : null}
      {draft.lines.length > 0 ? (
        <Button variant="danger" onClick={props.onDelete}>
          امسح الجرد ده
        </Button>
      ) : null}
      <footer className={styles.footer}>
        {refused ? (
          <p className={styles.problem} role="alert">
            فيه خانة مكتوب فيها عدد مش صحيح (باللون الأحمر). صلّحها الأول.
          </p>
        ) : null}
        <Button
          variant="primary"
          size="main"
          disabled={done === 0 && bad.size === 0}
          onClick={review}
        >
          راجع الفروق
        </Button>
      </footer>
    </>
  )
}
