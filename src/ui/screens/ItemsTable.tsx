import { Link } from 'react-router'
import type { ItemRow } from '../../data/deriveLedger'
import type { ItemSort, ItemSortKey } from '../../domain/items'
import { formatMoney } from '../../domain/money'
import { Bdi } from '../components/Bdi'
import { ItemMark, markOf } from '../components/ItemRow'
import { ItemName } from '../components/ItemName'
import { ItemThumb } from '../components/ItemThumb'
import { SizeText } from '../components/SizeText'
import styles from './ItemsTable.module.css'

interface Column {
  readonly key: ItemSortKey
  readonly label: string
  readonly number?: boolean
  /** Left out of the short table on the home screen. */
  readonly full?: boolean
}

const COLUMNS: readonly Column[] = [
  { key: 'page', label: 'ص', number: true },
  { key: 'code', label: 'الكود' },
  { key: 'name', label: 'الصنف' },
  { key: 'size', label: 'المقاس', full: true },
  { key: 'balance', label: 'الرصيد', number: true },
  { key: 'reorder', label: 'حد الطلب', number: true },
  { key: 'price', label: 'السعر', number: true, full: true },
  { key: 'status', label: 'الحالة' },
]

export interface ItemsTableProps {
  readonly rows: readonly ItemRow[]
  readonly caption: string
  readonly onOpen: (itemCode: string) => void
  /** With both, the headings sort. */
  readonly sort?: ItemSort | null
  readonly onSort?: (key: ItemSortKey) => void
  /** The short table: no price, and the size beside the name. */
  readonly short?: boolean
}

const ariaSort = (
  sort: ItemSort | null | undefined,
  key: ItemSortKey,
): 'ascending' | 'descending' | undefined =>
  sort?.key === key ? (sort.down ? 'descending' : 'ascending') : undefined

/** The items on a laptop: one line each, so a page of the store reads like the paper file. */
export function ItemsTable({ rows, caption, onOpen, sort, onSort, short }: ItemsTableProps) {
  const columns = short ? COLUMNS.filter((c) => !c.full) : COLUMNS
  return (
    <table className={styles.table} aria-label={caption}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              scope="col"
              className={c.number ? styles.num : undefined}
              aria-sort={ariaSort(sort, c.key)}
            >
              {onSort ? (
                <button type="button" className={styles.sort} onClick={() => onSort(c.key)}>
                  {c.label}
                  <svg viewBox="0 0 10 12" aria-hidden="true" focusable="false">
                    <path d={sort?.key === c.key && sort.down ? 'M2 4l3 4 3-4' : 'M2 8l3-4 3 4'} />
                  </svg>
                </button>
              ) : (
                c.label
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={r.item.code}
            className={styles.row}
            data-negative={r.pendingSettlement ? 'true' : undefined}
            onClick={(e) => {
              if (!(e.target instanceof Element) || e.target.closest('a') === null)
                onOpen(r.item.code)
            }}
          >
            <td className={styles.num}>{r.item.page}</td>
            <td className={styles.code}>
              <Bdi>{r.item.code}</Bdi>
            </td>
            <td>
              <span className={styles.item}>
                <ItemThumb code={r.item.code} size="sm" keepPlace />
                <Link to={`/items/${r.item.code}`} className={styles.name}>
                  {short ? <ItemName item={r.item} /> : r.item.nameAr}
                </Link>
                {r.changedSinceSeen ? <span className={styles.changed}>اتغيّر</span> : null}
              </span>
            </td>
            {short ? null : (
              <td className={styles.code}>
                <SizeText size={r.item.size} />
              </td>
            )}
            <td className={`${styles.num} ${styles.balance}`}>
              <Bdi>{r.balance}</Bdi>
            </td>
            <td className={styles.num}>{r.reorder}</td>
            {short ? null : (
              <td className={styles.num}>
                <Bdi>{formatMoney(r.item.priceMinor)}</Bdi>
              </td>
            )}
            <td>
              <span className={styles.status}>
                <ItemMark mark={markOf(r)} />
                {r.pendingSettlement ? 'تسوية معلّقة' : r.status}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
