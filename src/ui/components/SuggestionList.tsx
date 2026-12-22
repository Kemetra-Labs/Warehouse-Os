import { useEffect, useRef, type MouseEvent } from 'react'
import { usePhotos } from '../../data/PhotosProvider'
import type { NameGroup } from '../../domain/search'
import type { Item } from '../../domain/types'
import { Bdi } from './Bdi'
import { ItemName, SizeBadge } from './ItemName'
import { ItemThumb } from './ItemThumb'
import styles from './SuggestionList.module.css'

export const NO_MATCH = 'مفيش صنف بالرقم أو الاسم ده'

/** The DOM id of the nth option, so the input can point at it with aria-activedescendant. */
export const optionId = (listId: string, index: number): string => `${listId}-opt-${index}`

export interface SuggestionListProps {
  /** The id the combobox input points at with aria-controls. */
  readonly id: string
  /** Items of one name together: their sizes are what is chosen between. */
  readonly groups: readonly NameGroup<Item>[]
  /** How many items match in all. */
  readonly total: number
  readonly onShowAll: () => void
  /** The highlighted option (arrow keys), counted over all the groups, or -1 when none is. */
  readonly activeIndex: number
  readonly onPick: (item: Item) => void
  readonly balanceOf?: (itemCode: string) => number
}

/** Another item of the name has the same size: only the code tells them apart. */
const isTwin = (item: Item, group: readonly Item[]): boolean =>
  group.some((other) => other !== item && other.size.trim() === item.size.trim())

/** Keep the focus in the input: a tap must not blur it before the click lands. */
const keepFocus = (e: MouseEvent): void => e.preventDefault()

/**
 * The matches under a search box. An item alone shows its name, page and code; items that share a
 * name show it once, with a button per size. Tapping one picks it.
 */
export function SuggestionList(props: SuggestionListProps) {
  const { id, groups, total, activeIndex, onPick, balanceOf } = props
  const active = useRef<HTMLLIElement>(null)
  // Braces matter: newer browsers return a promise here, and an effect must return nothing.
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex])
  const { photos } = usePhotos()
  /** Sizes of one name look alike: the first photo among them stands for all. */
  const coverOf = (items: readonly Item[]): string =>
    items.find((i) => photos.has(i.code))?.code ?? ''
  if (groups.length === 0) return <p className={styles.empty}>{NO_MATCH}</p>

  const order = groups.flatMap((g) => g.items)
  const option = (item: Item) => {
    const i = order.indexOf(item)
    return {
      id: optionId(id, i),
      ref: i === activeIndex ? active : null,
      role: 'option',
      'aria-selected': i === activeIndex,
      onMouseDown: keepFocus,
      onClick: () => onPick(item),
    }
  }
  const balance = (item: Item) =>
    balanceOf ? (
      <span className={balanceOf(item.code) <= 0 ? styles.out : undefined}>
        {' · '}الرصيد <Bdi>{balanceOf(item.code)}</Bdi>
      </span>
    ) : null

  return (
    <>
      <ul id={id} role="listbox" aria-label="الأصناف المطابقة" className={styles.list}>
        {groups.map((group) => {
          const [only] = group.items
          return only && group.items.length === 1 ? (
            <li key={only.code} className={styles.option} {...option(only)}>
              <ItemThumb code={only.code} size="sm" />
              <span className={styles.text}>
                <span className={styles.name}>
                  <ItemName item={only} />
                </span>
                <span className={styles.meta}>
                  ص <Bdi>{only.page}</Bdi> · <Bdi>{only.code}</Bdi>
                  {balance(only)}
                </span>
              </span>
            </li>
          ) : (
            <li key={group.name} role="presentation" className={styles.group}>
              <span className={styles.heading}>
                <ItemThumb code={coverOf(group.items)} size="sm" />
                <span id={`${id}-${group.items[0]?.code}`} className={styles.name}>
                  {group.name}
                </span>
              </span>
              <ul
                role="group"
                aria-labelledby={`${id}-${group.items[0]?.code}`}
                className={styles.sizes}
              >
                {group.items.map((item) => (
                  <li key={item.code} className={styles.size} {...option(item)}>
                    <SizeBadge size={item.size.trim() === '' ? item.code : item.size} />
                    <span className={styles.meta}>
                      ص <Bdi>{item.page}</Bdi>
                      {isTwin(item, group.items) ? (
                        <>
                          {' · '}
                          <Bdi>{item.code}</Bdi>
                        </>
                      ) : null}
                      {balance(item)}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
      {total > order.length ? (
        <button
          type="button"
          className={styles.all}
          onMouseDown={keepFocus}
          onClick={props.onShowAll}
        >
          اعرض الكل ({total})
        </button>
      ) : null}
    </>
  )
}
