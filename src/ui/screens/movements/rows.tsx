import type { Ref } from 'react'
import { Link } from 'react-router'
import { formatDay } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import type { MovementView } from '../../../domain/movementsView'
import { Bdi } from '../../components/Bdi'
import { SizeBadge } from '../../components/ItemName'
import styles from '../Movements.module.css'
import { TypeMark } from './TypeMark'

export const signed = (n: number): string => (n > 0 ? `+${n}` : String(n))

/** "اتلغت" on a reversed movement; on a reversal, what it reverses. Null for neither. */
export function LinkNote({ view }: { readonly view: MovementView }) {
  if (view.reversedBy !== null) {
    const { reason } = view.reversedBy
    return (
      <span className={styles.note} data-note="reversed">
        اتلغت{reason === null ? null : ` — السبب: ${reason}`}
      </span>
    )
  }
  const original = view.reverses
  if (original === null) return null
  if (original.type === null || original.effect === null || original.businessDate === null) {
    return (
      <span className={styles.note} data-note="reverses">
        بتعكس حركة مش ظاهرة هنا
      </span>
    )
  }
  return (
    <span className={styles.note} data-note="reverses">
      بتعكس: {original.type} <Bdi>{signed(original.effect)}</Bdi>
      {original.docLabel === null ? null : ` من ${original.docLabel}`} بتاريخ{' '}
      <Bdi>{formatDay(original.businessDate)}</Bdi>
    </span>
  )
}

const dimmed = (v: MovementView): 'true' | undefined => (v.docCancelled ? 'true' : undefined)

export interface CardProps {
  readonly view: MovementView
  readonly position: number
  readonly size: number
  readonly measureRow: Ref<HTMLLIElement>
}

/** One movement on the phone: the whole card is the link to its document or item. */
export function MovementCard({ view: v, position, size, measureRow }: CardProps) {
  return (
    <li
      ref={measureRow}
      data-key={v.id}
      className={styles.item}
      aria-posinset={position}
      aria-setsize={size}
    >
      <Link
        to={v.link}
        className={styles.card}
        data-dim={dimmed(v)}
        data-testid="movement-row"
        data-id={v.id}
      >
        <span className={styles.cardTop}>
          <TypeMark type={v.type} />
          <span className={styles.name}>
            {v.itemName} <SizeBadge size={v.itemSize} />
          </span>
          <span className={styles.qty} aria-label={`الكمية ${signed(v.effect)}`}>
            <Bdi>{signed(v.effect)}</Bdi>
          </span>
        </span>
        <span className={styles.meta}>
          <Bdi>{v.itemCode}</Bdi>
          <Bdi>{formatDay(v.businessDate)}</Bdi>
          <span>{v.docLabel}</span>
          <span>
            السعر <Bdi>{formatMoney(v.priceMinor)}</Bdi>
          </span>
          {v.docCancelled ? <span className={styles.cancelled}>المستند اتلغى</span> : null}
        </span>
        <LinkNote view={v} />
      </Link>
    </li>
  )
}

export interface TableRowProps {
  readonly view: MovementView
  readonly rowIndex: number
  readonly measureRow: Ref<HTMLTableRowElement>
  readonly onOpen: (link: string) => void
}

/** One movement on a wide screen. The item cell holds the link; the whole row also opens it. */
export function MovementTableRow({ view: v, rowIndex, measureRow, onOpen }: TableRowProps) {
  return (
    <tr
      ref={measureRow}
      data-key={v.id}
      aria-rowindex={rowIndex}
      className={styles.tr}
      data-dim={dimmed(v)}
      data-testid="movement-row"
      data-id={v.id}
      onClick={(e) => {
        if (!(e.target instanceof Element) || e.target.closest('a') === null) onOpen(v.link)
      }}
    >
      <td>
        <TypeMark type={v.type} />
      </td>
      <td>
        <Link to={v.link} className={styles.rowLink}>
          {v.itemName} <SizeBadge size={v.itemSize} />
        </Link>
        <span className={styles.code}>
          <Bdi>{v.itemCode}</Bdi>
        </span>
        <LinkNote view={v} />
      </td>
      <td className={styles.numCell}>
        <span className={styles.qty}>
          <Bdi>{signed(v.effect)}</Bdi>
        </span>
      </td>
      <td>
        <Bdi>{formatDay(v.businessDate)}</Bdi>
      </td>
      <td>
        {v.docLabel}
        {v.docCancelled ? <span className={styles.cancelled}>المستند اتلغى</span> : null}
      </td>
      <td className={styles.numCell}>
        <Bdi>{formatMoney(v.priceMinor)}</Bdi>
      </td>
      <td className={styles.numCell}>
        <Bdi>{formatMoney(v.valueMinor)}</Bdi>
      </td>
    </tr>
  )
}
