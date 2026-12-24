import { useState } from 'react'
import { HOSPITAL_NAME, STORE_NAME } from '../../../app/nav'
import { isRealDay } from '../../../domain/dates'
import { parseQtyInput } from '../../../domain/fieldInput'
import { MAX_LINK, orderMessage, whatsappLink } from '../../../domain/orderMessage'
import { MAX_ORDER_QTY, type StillToCome } from '../../../domain/orders'
import type { CompanyPrice } from '../../../domain/prices'
import type { ReorderRow } from '../../../domain/reports'
import type { Item } from '../../../domain/types'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import { ItemName } from '../../components/ItemName'
import { replaceOnType } from '../../components/replaceOnType'
import { CompanyPrices } from '../CompanyPrices'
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
  readonly invalid: boolean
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
      aria-invalid={props.invalid}
      value={props.value}
      onFocus={replaceOnType}
      onChange={(e) => props.onChange(e.target.value)}
    />
  )
}

/** Pieces asked for now, over what was already on the way. */
export interface Asked {
  readonly itemCode: string
  readonly qty: number
}

interface OrderSheetProps {
  readonly rows: readonly ReorderRow[]
  readonly today: string
  /** What each company last asked for each item, and the days it usually takes. */
  readonly prices: ReadonlyMap<string, readonly CompanyPrice[]>
  readonly usualDays: ReadonlyMap<string, number>
  readonly onSave: (asked: readonly Asked[], day: string) => void
  readonly onClose: () => void
}

/** What was really asked for, out of the list: all of it unless something is unticked. */
export function OrderSheet(props: OrderSheetProps) {
  const { rows, today, prices, usualDays, onSave, onClose } = props
  const [day, setDay] = useState(today)
  // As the list was when it opened: a receipt that arrives meanwhile does not shuffle the ticks.
  // What is already on the way is not kept here: the caller adds it as it is on saving.
  const [lines, setLines] = useState(() =>
    rows.map((row) => ({
      row,
      on: row.suggested > 0,
      text: row.suggested > 0 ? String(row.suggested) : '',
    })),
  )
  const patch = (code: string, change: { on?: boolean; text?: string }): void =>
    setLines((prev) => prev.map((l) => (l.row.item.code === code ? { ...l, ...change } : l)))
  const badQty = (l: (typeof lines)[number]): boolean => {
    const qty = orderQty(l.text)
    return qty === null || qty + l.row.onTheWay > MAX_ORDER_QTY
  }
  const picked = lines.filter((l) => l.on)
  const wrong = picked.find(badQty)
  const dayOk = isRealDay(day) && day <= today
  const [copied, setCopied] = useState<string | null>(null)
  const ready = picked.length > 0 && wrong === undefined && dayOk
  // A message goes to one company: another's items are not for its eyes.
  const companies = new Set(picked.map((l) => l.row.item.supplier.trim()))
  const message = (): string =>
    orderMessage({
      from: `${STORE_NAME} - ${HOSPITAL_NAME}`,
      day,
      lines: picked.map((l) => ({
        nameAr: l.row.item.nameAr,
        size: l.row.item.size,
        code: l.row.item.code,
        qty: orderQty(l.text) ?? 0,
      })),
    })
  const tooLong = ready && whatsappLink(message()).length > MAX_LINK
  const copy = (): void => {
    const text = message()
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => setCopied(text))
      .catch(() => setCopied(''))
  }
  const save = (): void =>
    onSave(
      picked.map((l) => ({ itemCode: l.row.item.code, qty: orderQty(l.text) ?? 0 })),
      day,
    )

  return (
    <BottomSheet open title="اتطلب إيه؟" onClose={onClose}>
      <div className={styles.sheet}>
        <p className={styles.note}>شيل العلامة من اللي ما اتطلبش، وعدّل الكمية لو طلبت غيرها.</p>
        <DayField value={day} today={today} onChange={setDay} />
        {day < today ? (
          <p className={styles.note} role="status">
            لو جزء من الطلب وصل واتسجّل استلامه، اكتب اللي لسه جاي بس.
          </p>
        ) : null}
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
                  invalid={badQty({ row, on, text })}
                  onChange={(next) => patch(row.item.code, { text: next })}
                />
              ) : null}
              <div className={styles.compare}>
                <CompanyPrices
                  prices={prices.get(row.item.code) ?? []}
                  usualDays={usualDays}
                  label={`سعر ${row.item.nameAr} عند كل شركة`}
                />
              </div>
            </li>
          ))}
        </ul>
        {wrong || !dayOk ? (
          <p className={styles.wrong} role="status">
            {wrong
              ? `اكتب كمية مظبوطة لـ ${wrong.row.item.nameAr}.`
              : 'اختار يوم الطلب، ومايكونش بعد النهارده.'}
          </p>
        ) : null}
        <Button variant="primary" size="main" disabled={!ready} onClick={save}>
          سجّل {picked.length} صنف في الطريق
        </Button>
        {companies.size > 1 ? (
          <p className={styles.note}>
            الأصناف دي من أكتر من شركة. عشان تبعت الطلب للشركة، اختارها من «الشركة» فوق.
          </p>
        ) : (
          <>
            <p className={styles.note}>ابعت الرسالة للشركة الأول، وبعدين سجّل اللي اتطلب.</p>
            {tooLong ? (
              <p className={styles.note}>
                الطلب طويل على لينك واتساب. انسخ الرسالة والزقها في المحادثة.
              </p>
            ) : null}
            <Button
              disabled={!ready || tooLong}
              onClick={() => window.open(whatsappLink(message()), '_blank', 'noopener')}
            >
              ابعت الطلب على واتساب
            </Button>
            <Button disabled={!ready} onClick={copy}>
              انسخ الرسالة
            </Button>
            {copied === null || (copied !== '' && (!ready || copied !== message())) ? null : (
              <p className={styles.note} role="status">
                {copied === '' ? 'ما قدرناش ننسخ. استخدم زرار واتساب.' : 'الرسالة اتنسخت.'}
              </p>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  )
}

export interface OpenOrder {
  readonly item: Item
  readonly arrived: number
  readonly left: number
  readonly orderedOn: string
}

interface EditOrderProps {
  readonly order: OpenOrder
  readonly today: string
  readonly onSave: (order: StillToCome) => void
  /** `gaveUp`: the company will not bring it; otherwise it was written down by mistake. */
  readonly onDrop: (itemCode: string, gaveUp: boolean) => void
  readonly onClose: () => void
}

/** One order: how many are still to come, or none after all. */
export function EditOrder({ order, today, onSave, onDrop, onClose }: EditOrderProps) {
  const [text, setText] = useState(String(order.left))
  const [day, setDay] = useState(order.orderedOn)
  const [dropping, setDropping] = useState(false)
  const typed = orderQty(text)
  // The order holds what arrived of it too.
  const qty = typed !== null && typed + order.arrived > MAX_ORDER_QTY ? null : typed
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
            <QtyInput label="لسه جاي كام" value={text} invalid={qty === null} onChange={setText} />
          </label>
          <DayField value={day} today={today} onChange={setDay} />
        </div>
        {dropping ? (
          <>
            <p className={styles.note} role="status">
              الطلب هيتشال ليه؟ في الحالتين الصنف هيرجع لكشف الطلبات لو محتاج.
            </p>
            <Button variant="danger" onClick={() => onDrop(order.item.code, true)}>
              الشركة مش هتجيبه
            </Button>
            <Button variant="danger" onClick={() => onDrop(order.item.code, false)}>
              كان متسجّل بالغلط
            </Button>
            <Button onClick={() => setDropping(false)}>لأ، سيبه</Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="main"
              disabled={!ready}
              onClick={() =>
                qty === null
                  ? undefined
                  : onSave({ itemCode: order.item.code, left: qty, orderedOn: day })
              }
            >
              احفظ
            </Button>
            <Button onClick={() => setDropping(true)}>مش جاي خلاص، شيله من الطلبات</Button>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
