import { useRef, useState, type ReactNode } from 'react'
import { STORE_NAME } from '../../app/nav'
import type { MovementDoc } from '../../data/deriveLedger'
import { cairoToday } from '../../domain/dates'
import { code128Path } from '../../domain/code128'
import { formatDay, formatExpiry } from '../../domain/fieldInput'
import { postedTotals } from '../../domain/issue'
import { itemLabel, ltr } from '../../domain/itemLabel'
import { formatMoney } from '../../domain/money'
import { lineValueMinor, receiptTotalMinor } from '../../domain/receipt'
import type { Loan, LoanPermit } from '../../domain/loan'
import type { SupplierReturn } from '../../domain/supplierReturn'
import type { IssueBatch, Item, Receipt } from '../../domain/types'
import { voucherCode } from '../../domain/voucherCode'
import {
  HEADER_LINES,
  ISSUE_COLUMNS,
  ISSUE_SIGNATURES,
  issuePrices,
  RECEIPT_COLUMNS,
  RECEIPT_SIGNATURES,
  statusLine,
} from '../../excel/paper'
import { Bdi } from '../components/Bdi'
import { Button, type ButtonProps } from '../components/Button'
import styles from './PermitPaper.module.css'
import { useKeptTail } from './useKeptTail'
import { usePrintedAt } from './usePrintedAt'

type ItemInfo = Pick<Item, 'code' | 'nameAr' | 'size' | 'page'>

/**
 * The day it was printed. A component of its own, so that it is read again before `useKeptTail`,
 * which belongs to the paper around it, copies the line to the end of the sheet.
 */
function Stamp() {
  const printedAt = usePrintedAt()
  return (
    <p className={styles.stamp} data-tail>
      طُبع بتاريخ {formatDay(cairoToday(printedAt))}
    </p>
  )
}

const BAR_HEIGHT = 40
/** The empty modules each side that a scanner needs. */
const QUIET = 10

function CodeBars({ code }: { readonly code: string }) {
  const bars = code128Path(code, BAR_HEIGHT)
  if (bars === null) return null
  return (
    <figure className={styles.code}>
      <svg viewBox={`-${QUIET} 0 ${bars.modules + 2 * QUIET} ${BAR_HEIGHT}`}>
        <path d={bars.path} />
      </svg>
      <figcaption>
        <Bdi>{code}</Bdi>
      </figcaption>
    </figure>
  )
}

interface PaperProps {
  /** The document it is of: its code is printed as bars, to find it again from the signed paper. */
  readonly docId: string
  readonly title: string
  /** Names the document at the head of every page after the first. */
  readonly running: string
  readonly cancelled: boolean
  readonly wide?: boolean
  /** The lines above the table: who, when, which numbers. */
  readonly info: readonly string[]
  readonly columns: readonly string[]
  readonly signatures: readonly string[]
  readonly children: ReactNode
}

/**
 * An official document as the browser prints it: the same heading, columns, totals and signatures
 * as its Excel file. It is never shown on screen; printing shows it in place of the screen.
 */
/** A CSS string: nothing typed into a name can end it early. */
const cssString = (text: string): string => `"${text.replace(/["\\\n\r\f]/g, ' ')}"`

/**
 * The second page on says which document it belongs to. It is written in the page's margin, so a
 * permit of one page looks as it did.
 */
function runningHead(page: string, text: string): string {
  return (
    `@page ${page} { @top-center { content: ${cssString(text)}; font-size: 12px; } }` +
    `@page ${page}:first { @top-center { content: none; } }`
  )
}

function Paper(props: PaperProps) {
  const { docId, title, running, cancelled, wide, info, columns, signatures, children } = props
  const code = voucherCode(docId)
  const heading = cancelled ? `ملغي — ${title}` : title
  const paper = useRef<HTMLDivElement>(null)
  useKeptTail(paper)
  return (
    <div
      ref={paper}
      className={`${styles.paper} ${wide ? styles.wide : styles.tall}`}
      data-report
      data-testid="permit-paper"
      aria-hidden="true"
    >
      <style>
        {runningHead(
          wide ? 'permit-wide' : 'permit-tall',
          `${cancelled ? `ملغي — ${running}` : running} · ${ltr(code)}`,
        )}
      </style>
      <div className={styles.head}>
        <div className={styles.official}>
          {[...HEADER_LINES, STORE_NAME].map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <CodeBars code={code} />
      </div>
      <p className={styles.title}>{heading}</p>
      <div className={styles.info}>
        {info.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        {children}
      </table>
      <div className={styles.signatures} data-tail>
        {signatures.map((s) => (
          <p key={s}>
            <b>{s}</b>
            <span>الاسم:</span>
            <span>التوقيع:</span>
            <span>التاريخ:</span>
          </p>
        ))}
      </div>
      <Stamp />
    </div>
  )
}

export interface IssuePaperProps {
  readonly batch: IssueBatch & { readonly id: string }
  readonly items: readonly ItemInfo[]
  readonly movements: readonly MovementDoc[]
}

/** True once every price the paper needs is loaded. */
export const issuePaperReady = (p: Pick<IssuePaperProps, 'batch' | 'movements'>): boolean =>
  p.batch.status !== 'draft' && issuePrices(p.batch, p.movements) !== null

/** إذن صرف on paper. Nothing until its movements, which hold the prices, are loaded. */
export function IssuePaper({ batch, items, movements }: IssuePaperProps) {
  const prices = issuePrices(batch, movements)
  if (batch.status === 'draft' || prices === null) return null
  const byCode = new Map(items.map((i) => [i.code, i]))
  const nameOf = (code: string): string => {
    const item = byCode.get(code)
    return item ? itemLabel(item) : code
  }
  const totals = postedTotals(batch)
  const pieces = batch.issued.reduce((n, l) => n + l.qty, 0)
  return (
    <Paper
      docId={batch.id}
      title={`إذن صرف — دفعة ${batch.number}`}
      running={`إذن صرف — دفعة ${batch.number} · ${batch.rep}`}
      cancelled={batch.status === 'cancelled'}
      info={[
        `المندوب: ${batch.rep}`,
        `التاريخ: ${formatDay(batch.businessDate)}`,
        `الحالة: ${statusLine(batch)}`,
        `أرقام الأذون: ${batch.permits.join('، ')}`,
      ]}
      columns={ISSUE_COLUMNS}
      signatures={ISSUE_SIGNATURES}
    >
      <tbody>
        {batch.issued.map((line) => {
          const price = prices.get(line.n) ?? 0
          return (
            <tr key={line.n}>
              <td>{line.n}</td>
              <td>{byCode.get(line.itemCode)?.page}</td>
              <td>
                <Bdi>{line.itemCode}</Bdi>
              </td>
              <td className={styles.text}>{nameOf(line.itemCode)}</td>
              <td>{line.qty}</td>
              <td>{formatMoney(price)}</td>
              <td>{formatMoney(line.qty * price)}</td>
              <td className={styles.text}>
                {line.forItemCode === null ? '' : nameOf(line.forItemCode)}
              </td>
            </tr>
          )
        })}
      </tbody>
      <tbody className={styles.totals} data-totals>
        <tr>
          <th colSpan={4} scope="row">
            عدد القطع
          </th>
          <td>{pieces}</td>
          <td colSpan={3} />
        </tr>
        {[
          ['قيمة المطلوب', totals.requestedMinor] as const,
          ['قيمة المصروف', totals.issuedMinor] as const,
          ['الفرق', totals.differenceMinor] as const,
        ].map(([label, minor]) => (
          <tr key={label}>
            <th colSpan={6} scope="row">
              {label}
            </th>
            <td colSpan={2}>
              <Bdi>{formatMoney(minor)}</Bdi>
            </td>
          </tr>
        ))}
      </tbody>
    </Paper>
  )
}

export interface ReceiptPaperProps {
  readonly receipt: Receipt & { readonly id: string }
  readonly items: readonly ItemInfo[]
}

/** إذن استلام on paper: counted quantity times the receipt's own prices. */
export function ReceiptPaper({ receipt, items }: ReceiptPaperProps) {
  if (receipt.status === 'draft') return null
  const byCode = new Map(items.map((i) => [i.code, i]))
  return (
    <Paper
      wide
      docId={receipt.id}
      title="إذن استلام"
      running={`إذن استلام رقم ${ltr(receipt.deliveryNo)} · ${receipt.supplier}`}
      cancelled={receipt.status === 'cancelled'}
      info={[
        `الشركة: ${receipt.supplier}`,
        `رقم إذن التسليم: ${ltr(receipt.deliveryNo)}`,
        `رقم الفاتورة: ${ltr(receipt.invoiceNo)}`,
        `التاريخ: ${formatDay(receipt.businessDate)}`,
        `الحالة: ${statusLine(receipt)}`,
      ]}
      columns={RECEIPT_COLUMNS}
      signatures={RECEIPT_SIGNATURES}
    >
      <tbody>
        {receipt.lines.map((line) => {
          const item = line.itemCode === null ? undefined : byCode.get(line.itemCode)
          return (
            <tr key={line.n}>
              <td>{line.n}</td>
              <td>{item?.page}</td>
              <td>
                <Bdi>{line.itemCode}</Bdi>
              </td>
              <td className={styles.text}>{item ? itemLabel(item) : ''}</td>
              <td>
                <Bdi>{line.batchNo}</Bdi>
              </td>
              <td>
                <Bdi>{formatExpiry(line.expiry)}</Bdi>
              </td>
              <td>{line.invoicedQty}</td>
              <td>{line.countedQty}</td>
              <td>{formatMoney(line.priceMinor)}</td>
              <td>{formatMoney(lineValueMinor(line))}</td>
              <td className={styles.text}>{line.diffReason}</td>
            </tr>
          )
        })}
      </tbody>
      <tbody className={styles.totals} data-totals>
        <tr>
          <th colSpan={7} scope="row">
            الإجمالي
          </th>
          <td>{receipt.lines.reduce((sum, l) => sum + l.countedQty, 0)}</td>
          <td />
          <td>{formatMoney(receiptTotalMinor(receipt.lines))}</td>
          <td />
        </tr>
      </tbody>
    </Paper>
  )
}

const RETURN_COLUMNS = [
  'م',
  'ص',
  'الكود',
  'الصنف',
  'التشغيلة',
  'الصلاحية',
  'الكمية',
  'السعر',
  'القيمة',
]

/** إذن مرتجع للشركة on paper. A line cancelled alone is left out of it. */
export function ReturnPaper({
  permit,
  items,
}: {
  readonly permit: SupplierReturn
  readonly items: readonly ItemInfo[]
}) {
  const byCode = new Map(items.map((i) => [i.code, i]))
  const lines = permit.cancelled ? permit.lines : permit.lines.filter((l) => !l.cancelled)
  return (
    <Paper
      wide
      docId={permit.id}
      title={`إذن مرتجع للشركة رقم ${permit.number}`}
      running={`إذن مرتجع للشركة رقم ${permit.number} · ${permit.supplier}`}
      cancelled={permit.cancelled}
      info={[
        `الشركة: ${permit.supplier}`,
        `التاريخ: ${formatDay(permit.day)}`,
        `السبب: ${permit.reason}`,
      ]}
      columns={RETURN_COLUMNS}
      signatures={RECEIPT_SIGNATURES}
    >
      <tbody>
        {lines.map((line, i) => {
          const item = byCode.get(line.itemCode)
          return (
            <tr key={line.id}>
              <td>{i + 1}</td>
              <td>{item?.page}</td>
              <td>
                <Bdi>{line.itemCode}</Bdi>
              </td>
              <td className={styles.text}>{item ? itemLabel(item) : ''}</td>
              <td>
                <Bdi>{line.batchNo}</Bdi>
              </td>
              <td>
                <Bdi>{formatExpiry(line.expiry)}</Bdi>
              </td>
              <td>{line.qty}</td>
              <td>{formatMoney(line.priceMinor)}</td>
              <td>{formatMoney(line.qty * line.priceMinor)}</td>
            </tr>
          )
        })}
      </tbody>
      <tbody className={styles.totals} data-totals>
        <tr>
          <th colSpan={6} scope="row">
            الإجمالي
          </th>
          <td>{lines.reduce((n, l) => n + l.qty, 0)}</td>
          <td />
          <td>{formatMoney(lines.reduce((n, l) => n + l.qty * l.priceMinor, 0))}</td>
        </tr>
      </tbody>
    </Paper>
  )
}

const LOAN_TITLES = {
  lent: { loan: 'إذن سلفة', back: 'إذن رجوع سلفة' },
  borrowed: { loan: 'إذن استلاف', back: 'إذن رد استلاف' },
} as const
const LOAN_SIGNATURES = ['أمين المخزن', 'مندوب المستشفى', 'يعتمد']

/** One permit of a loan on paper: the loan itself, or a payment back. */
export function LoanPaper({
  loan,
  permit,
  docId,
  items,
}: {
  readonly loan: Loan
  /** `loan` itself, or one of its paybacks. */
  readonly permit: LoanPermit
  /** The loan's id, or `paybackDocId`. */
  readonly docId: string
  readonly items: readonly ItemInfo[]
}) {
  const byCode = new Map(items.map((i) => [i.code, i]))
  const lines = permit.cancelled ? permit.lines : permit.lines.filter((l) => !l.cancelled)
  const itself = permit === loan
  return (
    <Paper
      wide
      docId={docId}
      title={`${LOAN_TITLES[loan.side][itself ? 'loan' : 'back']} رقم ${permit.number}`}
      running={`${LOAN_TITLES[loan.side][itself ? 'loan' : 'back']} رقم ${permit.number} · ${loan.hospital}`}
      cancelled={permit.cancelled}
      info={[
        `المستشفى: ${loan.hospital}`,
        `التاريخ: ${formatDay(permit.day)}`,
        itself
          ? `ملاحظة: ${loan.note}`
          : `عن الإذن رقم ${loan.number} بتاريخ ${formatDay(loan.day)}`,
      ]}
      columns={RETURN_COLUMNS}
      signatures={LOAN_SIGNATURES}
    >
      <tbody>
        {lines.map((line, i) => {
          const item = byCode.get(line.itemCode)
          return (
            <tr key={line.id}>
              <td>{i + 1}</td>
              <td>{item?.page}</td>
              <td>
                <Bdi>{line.itemCode}</Bdi>
              </td>
              <td className={styles.text}>{item ? itemLabel(item) : ''}</td>
              <td>
                <Bdi>{line.batchNo}</Bdi>
              </td>
              <td>
                <Bdi>{formatExpiry(line.expiry)}</Bdi>
              </td>
              <td>{line.qty}</td>
              <td>{formatMoney(line.priceMinor)}</td>
              <td>{formatMoney(line.qty * line.priceMinor)}</td>
            </tr>
          )
        })}
      </tbody>
      <tbody className={styles.totals} data-totals>
        <tr>
          <th colSpan={6} scope="row">
            الإجمالي
          </th>
          <td>{lines.reduce((n, l) => n + l.qty, 0)}</td>
          <td />
          <td>{formatMoney(lines.reduce((n, l) => n + l.qty * l.priceMinor, 0))}</td>
        </tr>
      </tbody>
    </Paper>
  )
}

export const PAPER_NOT_READY = 'المستند لسه بيتحمّل. استنى لحظة وجرّب تاني.'

export interface PaperButtonProps extends Pick<ButtonProps, 'variant' | 'size'> {
  /** The paper is on the page; until then a tap says to wait instead of printing the screen. */
  readonly ready: boolean
}

/** "اطبع الإذن": opens the browser's own print window on the document's paper, like the reports. */
export function PaperButton({ ready, variant, size }: PaperButtonProps) {
  const [early, setEarly] = useState(false)
  return (
    <>
      {early && !ready ? (
        <p className={styles.early} role="alert">
          {PAPER_NOT_READY}
        </p>
      ) : null}
      <Button
        variant={variant}
        size={size}
        data-main={size === 'main' ? true : undefined}
        onClick={() => {
          setEarly(!ready)
          if (ready) window.print()
        }}
      >
        اطبع الإذن
      </Button>
    </>
  )
}
