import { useState } from 'react'
import { formatMoney } from '../../domain/money'
import { priceChanged } from '../../domain/receipt'
import { isExpired } from '../../domain/receiptEdit'
import type { Item, ReceiptLine } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { FieldValidityProvider, useValidityScope } from '../components/FieldValidity'
import { ItemName } from '../components/ItemName'
import { QtyBox, QtyStepper } from '../components/QtyStepper'
import { ExpiredChip, ExpiredReason, LineFields } from './LineFields'
import styles from './LineCard.module.css'

export interface LineCardProps {
  readonly line: ReceiptLine
  /** The item the line points at; null while the GTIN is unresolved. */
  readonly item: Item | null
  readonly businessDate: string
  /** `pending` is being filled in and joins the receipt by itself; `saved` is on it. */
  readonly mode: 'pending' | 'saved'
  readonly onChange: (patch: Partial<ReceiptLine>) => void
  /** Pending only: whether the counted field now holds a whole number (false: text that is not one). */
  readonly onCountedValidChange?: (valid: boolean) => void
  /** Pending only: the same for the invoiced field. */
  readonly onInvoicedValidChange?: (valid: boolean) => void
  readonly onPickItem: () => void
  readonly onDiscard?: () => void
  readonly onRemove?: () => void
  readonly onAddBatch?: () => void
}

function Heading({ line, item, onPickItem }: Pick<LineCardProps, 'line' | 'item' | 'onPickItem'>) {
  if (item) {
    return (
      <div>
        <strong className={styles.name}>
          <ItemName item={item} />
        </strong>
        <span className={styles.code}>
          ص {item.page} · <Bdi>{item.code}</Bdi>
          {line.scannedGtin ? (
            <>
              {' '}
              · GTIN <Bdi>{line.scannedGtin}</Bdi>
            </>
          ) : null}
        </span>
      </div>
    )
  }
  return (
    <div className={styles.unknown} data-field="item">
      <strong className={styles.name}>
        باركود <Bdi>{line.scannedGtin ?? '؟'}</Bdi> مش معروف
      </strong>
      <Button variant="secondary" onClick={onPickItem}>
        اختار الصنف
      </Button>
    </div>
  )
}

/**
 * The open line: counted beside invoiced, batch and expiry under them, then the price as a button
 * that opens its field. What the line still needs is said by the screen's one button.
 */
function PendingBody(props: LineCardProps) {
  const { line, businessDate, onChange } = props
  // What the barcode filled in when the line opened; the card is keyed per line, so this is fixed.
  const [read] = useState({ batchNo: line.batchNo, expiry: line.expiry })
  // Once open the price stays open: closing it could drop text that is not a price yet.
  const [pricing, setPricing] = useState(false)
  const changed = priceChanged(line)

  return (
    <>
      <div className={styles.counts}>
        <div className={styles.counted}>
          <span className={styles.label} aria-hidden="true">
            اتعدّ
          </span>
          <QtyStepper
            value={line.countedQty}
            label="اللي اتعدّ"
            onCommit={(countedQty) => onChange({ countedQty })}
            onValidChange={props.onCountedValidChange}
          />
        </div>
        <div data-field="invoiced">
          <QtyBox
            value={line.invoicedQty}
            label="الكمية في الفاتورة"
            onCommit={(invoicedQty) => onChange({ invoicedQty })}
            onValidChange={props.onInvoicedValidChange}
          />
        </div>
      </div>
      <LineFields
        line={line}
        businessDate={businessDate}
        onChange={onChange}
        scope="batch"
        scanned={{
          batch: read.batchNo !== null && read.batchNo === line.batchNo,
          expiry: read.expiry !== null && read.expiry === line.expiry,
        }}
      />
      <ExpiredReason line={line} businessDate={businessDate} onChange={onChange} />
      {pricing ? (
        <LineFields line={line} businessDate={businessDate} onChange={onChange} scope="price" />
      ) : null}
      <div className={styles.actions}>
        {pricing ? null : (
          <Button onClick={() => setPricing(true)}>
            السعر <Bdi>{formatMoney(line.priceMinor)}</Bdi> · تعديل
            {changed ? (
              <>
                {' '}
                (كان <Bdi>{formatMoney(line.prevPriceMinor)}</Bdi>)
              </>
            ) : null}
          </Button>
        )}
        <Button variant="danger" onClick={props.onDiscard}>
          امسح السطر
        </Button>
      </div>
    </>
  )
}

/** Shown when the editor refuses to close over a field that is not a number. */
function BadFieldNote() {
  return (
    <p className={styles.summary} role="alert" data-testid="bad-field-note">
      فيه خانة مكتوب فيها رقم مش صحيح (باللون الأحمر). صلّحها الأول وبعدين اقفل.
    </p>
  )
}

/** A line already on the receipt: one row, and tapping it opens its fields and its actions. */
function SavedBody(props: LineCardProps) {
  const { line, item, businessDate, onChange } = props
  const [open, setOpen] = useState(false)
  const scope = useValidityScope()
  const complete = line.invoicedQty > 0 && line.countedQty === line.invoicedQty
  const toggle = (): void => (open ? void (scope.leave() && setOpen(false)) : setOpen(true))
  return (
    <>
      <button type="button" className={styles.row} aria-expanded={open} onClick={toggle}>
        <i
          className={`${styles.mark} ${complete ? styles.markOk : styles.markAttn}`}
          aria-hidden="true"
        />
        <span>
          <span className={styles.name}>
            {item ? (
              <ItemName item={item} />
            ) : (
              <>
                باركود <Bdi>{line.scannedGtin ?? '؟'}</Bdi> مش معروف
              </>
            )}
          </span>
          <span className={styles.code}>
            {item ? <Bdi>{item.code}</Bdi> : 'اختار الصنف'}
            {line.batchNo ? (
              <>
                {' · '}
                <Bdi>{line.batchNo}</Bdi>
              </>
            ) : null}
            {complete ? null : ` · في الفاتورة ${line.invoicedQty}`}
          </span>
          {isExpired(line, businessDate) ? <ExpiredChip /> : null}
        </span>
        <b className={styles.count}>{line.countedQty}</b>
      </button>
      {item ? null : <Button onClick={props.onPickItem}>اختار الصنف</Button>}
      {open ? (
        <>
          <FieldValidityProvider value={scope.report}>
            <LineFields line={line} businessDate={businessDate} onChange={onChange} scope="all" />
          </FieldValidityProvider>
          {scope.stuck ? <BadFieldNote /> : null}
          <div className={styles.actions}>
            <Button onClick={toggle}>إغلاق</Button>
            {item ? <Button onClick={props.onAddBatch}>تشغيلة تانية</Button> : null}
            <Button variant="danger" onClick={props.onRemove}>
              حذف
            </Button>
          </div>
        </>
      ) : null}
    </>
  )
}

/**
 * One receipt line. The open one is the card being filled in; a saved one is a single row that
 * opens to edit. The counting list shows the newest on top.
 */
export function LineCard(props: LineCardProps) {
  const { line, item, mode } = props
  return (
    <section
      className={`${styles.card} ${mode === 'pending' ? styles.pending : styles.saved}`}
      data-testid={`${mode}-line`}
    >
      {mode === 'pending' ? (
        <>
          <Heading line={line} item={item} onPickItem={props.onPickItem} />
          <PendingBody {...props} />
        </>
      ) : (
        <SavedBody {...props} />
      )}
    </section>
  )
}
