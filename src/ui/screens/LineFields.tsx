import { useState } from 'react'
import {
  formatExpiry,
  formatPriceInput,
  parseExpiryInput,
  parsePriceInput,
  parseQtyInput,
} from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import { priceChanged } from '../../domain/receipt'
import { hasBadExpiry, isExpired } from '../../domain/receiptEdit'
import type { ReceiptLine } from '../../domain/types'
import { ParsedField, type Parsed } from '../components/ParsedField'
import styles from './LineCard.module.css'

const FROM_BARCODE = 'من الباركود'

export const asText = (value: string | null): string => value ?? ''

const parseText = (text: string): Parsed<string | null> => ({
  ok: true,
  value: text.trim() === '' ? null : text.trim(),
})
const parseQty = (text: string): Parsed<number> => {
  const n = parseQtyInput(text)
  return n === null ? { ok: false } : { ok: true, value: n }
}
const parsePrice = (text: string): Parsed<number> => {
  const n = parsePriceInput(text)
  return n === null ? { ok: false } : { ok: true, value: n }
}
/** An expiry that does not read is kept as typed, so the card and the review can flag it. */
const parseExpiry = (text: string): Parsed<string | null> => {
  const r = parseExpiryInput(text)
  if (r.kind === 'ok') return { ok: true, value: r.value }
  return { ok: true, value: r.kind === 'empty' ? null : text.trim() }
}

export interface LineFieldsProps {
  readonly line: ReceiptLine
  readonly businessDate: string
  readonly onChange: (patch: Partial<ReceiptLine>) => void
  /**
   * `batch`: batch and expiry only (the open line, whose card holds its counts, its price button
   * and its expired-batch note). `price`: price and manufacture date (behind that button). `all`:
   * everything, with both quantities and the note (a line already on the receipt).
   */
  readonly scope: 'batch' | 'price' | 'all'
  /** `batch` only: which of the two still hold what the barcode gave. */
  readonly scanned?: { readonly batch: boolean; readonly expiry: boolean }
}

export interface ExpiredReasonProps {
  readonly line: ReceiptLine
  readonly businessDate: string
  readonly onChange: (patch: Partial<ReceiptLine>) => void
}

/** A calm amber chip with a clock: the batch is past its expiry. A flag, never a block. */
export function ExpiredChip() {
  return (
    <span className={styles.expiredChip} data-testid="expired-chip">
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <circle cx="8" cy="8" r="5.5" />
        <path d="M8 5v3.2l2 1.3" />
      </svg>
      الصلاحية منتهية
    </span>
  )
}

/**
 * An expired batch: the chip, and an optional note behind a small button (shown at once when a
 * note is already there). Nothing while the batch is in date. It never blocks.
 */
export function ExpiredReason({ line, businessDate, onChange }: ExpiredReasonProps) {
  const [writing, setWriting] = useState(false)
  if (!isExpired(line, businessDate)) return null
  const hasNote = (line.expiredReason ?? '').trim() !== ''
  return (
    <div className={styles.expired} role="status">
      <ExpiredChip />
      {writing || hasNote ? (
        <ParsedField
          label="ملاحظة الصلاحية (اختياري)"
          value={line.expiredReason}
          format={asText}
          parse={parseText}
          onCommit={(expiredReason) => onChange({ expiredReason })}
        />
      ) : (
        <button type="button" className={styles.noteButton} onClick={() => setWriting(true)}>
          + ملاحظة (اختياري)
        </button>
      )}
    </div>
  )
}

/** The typed fields of a receipt line, and the reason box when this card does not show it elsewhere. */
export function LineFields({ line, businessDate, onChange, scope, scanned }: LineFieldsProps) {
  const changed = priceChanged(line)
  return (
    <>
      <div className={styles.fields}>
        {scope === 'price' ? null : (
          <>
            <ParsedField
              label="رقم التشغيلة"
              dir="ltr"
              value={line.batchNo}
              format={asText}
              parse={parseText}
              onCommit={(batchNo) => onChange({ batchNo })}
              hint={scanned?.batch ? FROM_BARCODE : undefined}
            />
            <div data-field="expiry">
              <ParsedField
                label="الصلاحية"
                dir="ltr"
                inputMode="numeric"
                placeholder="MM/YYYY"
                tidies
                value={line.expiry}
                format={(v) => formatExpiry(v)}
                parse={parseExpiry}
                onCommit={(expiry) => onChange({ expiry })}
                hint={
                  hasBadExpiry(line)
                    ? 'التاريخ مش مفهوم'
                    : scanned?.expiry
                      ? FROM_BARCODE
                      : undefined
                }
              />
            </div>
          </>
        )}
        {scope === 'all' ? (
          <>
            <ParsedField
              label="الكمية في الفاتورة"
              dir="ltr"
              inputMode="numeric"
              replaces
              value={line.invoicedQty}
              format={String}
              parse={parseQty}
              onCommit={(invoicedQty) => onChange({ invoicedQty })}
            />
            <ParsedField
              label="اللي اتعدّ"
              dir="ltr"
              inputMode="numeric"
              replaces
              value={line.countedQty}
              format={String}
              parse={parseQty}
              onCommit={(countedQty) => onChange({ countedQty })}
            />
          </>
        ) : null}
        {scope === 'batch' ? null : (
          <>
            <ParsedField
              label="السعر"
              dir="ltr"
              inputMode="decimal"
              replaces
              value={line.priceMinor}
              format={formatPriceInput}
              parse={parsePrice}
              onCommit={(priceMinor) => onChange({ priceMinor })}
              changed={changed}
              hint={changed ? `كان ${formatMoney(line.prevPriceMinor)}` : undefined}
            />
            <ParsedField
              label="تاريخ التصنيع (اختياري)"
              dir="ltr"
              inputMode="numeric"
              placeholder="MM/YYYY"
              tidies
              value={line.mfgDate}
              format={(v) => formatExpiry(v)}
              parse={parseExpiry}
              onCommit={(mfgDate) => onChange({ mfgDate })}
            />
          </>
        )}
      </div>
      {scope === 'all' ? (
        <ExpiredReason line={line} businessDate={businessDate} onChange={onChange} />
      ) : null}
    </>
  )
}
