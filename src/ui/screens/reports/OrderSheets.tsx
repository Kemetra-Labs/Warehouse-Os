import { useState } from 'react'
import { isRealDay } from '../../../domain/dates'
import { parseQtyInput } from '../../../domain/fieldInput'
import { MAX_ORDER_QTY, type NewOrder } from '../../../domain/orders'
import type { ReorderRow } from '../../../domain/reports'
import type { Item } from '../../../domain/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import { ItemName } from '../../components/ItemName'
import styles from './OrderSheets.module.css'

/** A quantity that can be on order; null for anything else. */
const orderQty = (text: string): number | null => parseQtyInput(text) || null

function DayField(props: {
  readonly value: string
  readonly today: string
  readonly onChange: (day: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>اتطلب يوم</span>
      <input
        type="date"
        max={props.today}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  )
}

function QtyInput(props: {
  readonly label: string
  readonly value: string
  readonly onChange: (text: string) => void
}) {
  return (
    <input
      className={styles.qty}
      type="text"
      inputMode="numeric"
      dir="ltr"
      autoComplete="off"
      aria-label={props.label}
      aria-invalid={orderQty(props.value) === null}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  )
}

interface OrderSheetProps {
  readonly rows: readonly ReorderRow[]
  readonly today: string
  readonly onSave: (orders: readonly NewOrder[]) => void
  readonly onClose: () => void
}

/** What was really asked for, out of the list: all of it unless something is unticked. */
export function OrderSheet({ rows, today, onSave, onClose }: OrderSheetProps) {
  const [day, setDay] = useState(today)
  // As the list was when it opened: a receipt that arrives meanwhile does not shuffle the ticks.
  const [lines, setLines] = useState(() =>
    rows.map((row) => ({ row, on: row.suggested > 0, text: String(row.suggested) })),
  )
  const patch = (code: string, change: { on?: boolean; text?: string }): void =>
    setLines((prev) => prev.map((l) => (l.row.item.code === code ? { ...l, ...change } : l)))
  const picked = lines.filter((l) => l.on)
  const orders = picked.flatMap((l): NewOrder[] => {
    const qty = orderQty(l.text)
    // The item keeps one order: what was still to come of the last one goes on in it.
    return qty === null || qty + l.row.onTheWay > MAX_ORDER_QTY
      ? []
      : [{ itemCode: l.row.item.code, qty: qty + l.row.onTheWay, orderedOn: day }]
  })
  const ready =
    orders.length > 0 && orders.length === picked.length && isRealDay(day) && day <= today

  return (
    <BottomSheet open title="اتطلب إيه؟" onClose={onClose}>
      <div className={styles.sheet}>
        <p className={styles.note}>شيل العلامة من اللي ما اتطلبش، وعدّل الكمية لو طلبت غيرها.</p>
        <DayField value={day} today={today} onChange={setDay} />
        {lines.length > 1 ? (
          <Button
            onClick={() => setLines((prev) => prev.map((l) => ({ ...l, on: !picked.length })))}
          >
            {picked.length > 0 ? 'شيل كل العلامات' : 'علّم الكل'}
          </Button>
        ) : null}
        <ul className={styles.lines} aria-label="الأصناف اللي اتطلبت">
          {lines.map(({ row, on, text }) => (
            <li key={row.item.code}>
              <label className={styles.pick}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => patch(row.item.code, { on: e.target.checked })}
                />
                <ItemName item={row.item} />
              </label>
              {on ? (
                <QtyInput
                  label={`الكمية المطلوبة من ${row.item.nameAr}`}
                  value={text}
                  onChange={(next) => patch(row.item.code, { text: next })}
                />
              ) : null}
            </li>
          ))}
        </ul>
        <Button variant="primary" size="main" disabled={!ready} onClick={() => onSave(orders)}>
          سجّل {picked.length} صنف في الطريق
        </Button>
      </div>
    </BottomSheet>
  )
}

export interface OpenOrder {
  readonly item: Item
  readonly left: number
  readonly orderedOn: string
}

interface EditOrderProps {
  readonly order: OpenOrder
  readonly today: string
  readonly onSave: (order: NewOrder) => void
  readonly onDrop: (itemCode: string) => void
  readonly onClose: () => void
}

/** One order: how many are still to come, or none after all. */
export function EditOrder({ order, today, onSave, onDrop, onClose }: EditOrderProps) {
  const [text, setText] = useState(String(order.left))
  const [day, setDay] = useState(order.orderedOn)
  const qty = orderQty(text)
  const ready = qty !== null && isRealDay(day) && day <= today
  return (
    <BottomSheet open title="عدّل الطلب" onClose={onClose}>
      <div className={styles.sheet}>
        <p className={styles.note}>
          <ItemName item={order.item} />
        </p>
        <div className={styles.pair}>
          <label className={styles.field}>
            <span>لسه جاي كام</span>
            <QtyInput label="لسه جاي كام" value={text} onChange={setText} />
          </label>
          <DayField value={day} today={today} onChange={setDay} />
        </div>
        <Button
          variant="primary"
          size="main"
          disabled={!ready}
          onClick={() =>
            qty === null ? undefined : onSave({ itemCode: order.item.code, qty, orderedOn: day })
          }
        >
          احفظ
        </Button>
        <Button onClick={() => onDrop(order.item.code)}>مش جاي خلاص، شيله من الطلبات</Button>
      </div>
    </BottomSheet>
  )
}
