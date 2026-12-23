import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { useData } from '../../data/DataProvider'
import { useOrders } from '../../data/OrdersProvider'
import { useLedger } from '../../data/useLedger'
import { cairoToday } from '../../domain/dates'
import { attentionRows } from '../../domain/items'
import { onTheWay } from '../../domain/orders'
import { expiryAlerts } from '../../domain/reports'
import { ItemRow } from '../components/ItemRow'
import { ItemsTable } from './ItemsTable'
import styles from './NeedsAttention.module.css'

export interface NeedsAttentionProps {
  readonly max: number
  /** A table instead of cards (the laptop). */
  readonly table?: boolean
}

/**
 * Items below zero (تسويات معلّقة), out of stock or to reorder, then what another device changed,
 * until it is opened. A tap opens the item card, and opening the card is what clears the
 * highlight (`markItemSeen` in ItemCard); the others stay listed until they are dealt with.
 */
export function NeedsAttention({ max, table = false }: NeedsAttentionProps) {
  const { rows } = useLedger()
  const { movements } = useData()
  const navigate = useNavigate()
  const today = cairoToday()
  const expiring = useMemo(
    () => expiryAlerts(rows, movements, today).filter((a) => a.level !== 'later').length,
    [rows, movements, today],
  )
  const { orders } = useOrders()
  const coming = useMemo(
    () => new Set(onTheWay(orders, movements).map((o) => o.itemCode)),
    [orders, movements],
  )
  const flagged = attentionRows(rows)
  const ordered = flagged.filter((r) => coming.has(r.item.code)).length
  const open = (code: string): void => void navigate(`/items/${code}`)
  if (rows.length === 0) return null

  return (
    <section className={styles.panel} aria-labelledby="needs-attention">
      <h2 id="needs-attention" className={styles.title}>
        محتاجة انتباهك
      </h2>
      {flagged.length === 0 ? (
        <p className={styles.calm}>كل الأصناف رصيدها كويس.</p>
      ) : table ? (
        <ItemsTable rows={flagged.slice(0, max)} caption="محتاجة انتباهك" onOpen={open} short />
      ) : (
        <ul className={styles.list}>
          {flagged.slice(0, max).map((r) => (
            <li key={r.item.code}>
              <ItemRow row={r} onOpen={open} />
            </li>
          ))}
        </ul>
      )}
      {flagged.length > max ? (
        <p className={styles.more}>
          و {flagged.length - max} أصناف تانية. <Link to="/reports/reorder">افتح كشف الطلبات</Link>
        </p>
      ) : null}
      {ordered > 0 ? (
        <p className={styles.more}>
          من كل الأصناف دي {ordered} اتطلب وفي الطريق.{' '}
          <Link to="/reports/reorder">شوف الطلبات</Link>
        </p>
      ) : null}
      {expiring > 0 ? (
        <p className={styles.more}>
          {expiring} تشغيلة انتهت أو هتنتهي خلال 90 يوم.{' '}
          <Link to="/reports/expiry">شوف الصلاحيات</Link>
        </p>
      ) : null}
    </section>
  )
}
