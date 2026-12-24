import { coverage, type CoverageRow, type IssueDraft } from '../../domain/issue'
import type { IssuedLine, Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import type { CountRow } from '../components/CountTable'
import { itemLabel } from '../../domain/itemLabel'
import { ItemName } from '../components/ItemName'
import { ItemPlace } from '../components/ItemPlace'
import type { DotState } from '../components/StatusDot'
import styles from './IssueRows.module.css'

export interface IssueRowsInput {
  readonly draft: IssueDraft
  readonly items: readonly Item[]
  /** Items whose lines go beyond the balance (empty for a posted batch). */
  readonly overdrawn: ReadonlySet<string>
}

export const sumQty = (lines: readonly { readonly qty: number }[]): number =>
  lines.reduce((s, l) => s + l.qty, 0)
const hasText = (value: string | null): boolean => value !== null && value.trim() !== ''

/** The reason written on an item's lines, trimmed; '' when there is none. */
export const reasonOf = (lines: readonly IssuedLine[]): string =>
  (lines.find((l) => hasText(l.negativeReason))?.negativeReason ?? '').trim()

/** The lines that issue a requested item from itself. */
export const directLines = (draft: IssueDraft, itemCode: string): IssuedLine[] =>
  draft.issued.filter((l) => l.itemCode === itemCode && l.forItemCode === null)

/** The substitutes given for a requested item, one entry per substitute item. */
export function substitutesOf(
  draft: IssueDraft,
  forItemCode: string,
): { readonly itemCode: string; readonly lines: IssuedLine[] }[] {
  const lines = draft.issued.filter((l) => l.forItemCode === forItemCode)
  return [...new Set(lines.map((l) => l.itemCode))].map((itemCode) => ({
    itemCode,
    lines: lines.filter((l) => l.itemCode === itemCode),
  }))
}

function ReasonNote({
  lines,
  overdrawn,
}: {
  readonly lines: readonly IssuedLine[]
  readonly overdrawn: boolean
}) {
  const reason = reasonOf(lines)
  if (!overdrawn && reason === '') return null
  return (
    <span className={styles.amber}>
      {overdrawn ? 'الصرف أكتر من الرصيد' : 'صرف بالسالب'}
      {reason !== '' ? ` · السبب: ${reason}` : ''}
    </span>
  )
}

function requestState(row: CoverageRow, flagged: boolean): DotState {
  if (row.shortQty > 0) return 'miss'
  return row.substituteQty > 0 || flagged ? 'warn' : 'match'
}

function requestRow(row: CoverageRow, input: IssueRowsInput): CountRow {
  const { draft, items, overdrawn } = input
  const item = items.find((i) => i.code === row.itemCode)
  const direct = directLines(draft, row.itemCode)
  const flagged = overdrawn.has(row.itemCode) || reasonOf(direct) !== ''
  return {
    key: `r-${row.itemCode}`,
    name: item ? <ItemName item={item} /> : row.itemCode,
    sub: (
      <>
        <span className={styles.sub}>
          {item ? <>ص {item.page} · </> : null}
          <Bdi>{row.itemCode}</Bdi>
          {item ? <ItemPlace item={item} /> : null}
        </span>
        {row.shortQty > 0 ? <span className={styles.short}>ناقص {row.shortQty}</span> : null}
        <ReasonNote lines={direct} overdrawn={overdrawn.has(row.itemCode)} />
      </>
    ),
    requested: row.requestedQty,
    delivered: row.directQty,
    state: requestState(row, flagged),
  }
}

function substituteRows(row: CoverageRow, input: IssueRowsInput): CountRow[] {
  const { draft, items, overdrawn } = input
  const target = items.find((i) => i.code === row.itemCode)
  return substitutesOf(draft, row.itemCode).map(({ itemCode, lines }) => {
    const item = items.find((i) => i.code === itemCode)
    return {
      key: `s-${row.itemCode}-${itemCode}`,
      name: item ? <ItemName item={item} /> : itemCode,
      sub: (
        <>
          <span className={`${styles.sub} ${styles.marker}`}>
            بديل عن {sumQty(lines)} {target ? itemLabel(target) : row.itemCode}
            {item ? <ItemPlace item={item} /> : null}
          </span>
          <ReasonNote lines={lines} overdrawn={overdrawn.has(itemCode)} />
        </>
      ),
      requested: null,
      delivered: sumQty(lines),
      state: overdrawn.has(itemCode) || reasonOf(lines) !== '' ? 'warn' : 'match',
    }
  })
}

/**
 * The مطلوب | اتصرف rows of the review and of a posted batch (FR-040): each requested item, then
 * the substitutes given for it as rows of their own with no request (FR-043). A row covered by a
 * substitute or a reason is amber, one that is still short is red.
 */
export function buildIssueRows(input: IssueRowsInput): CountRow[] {
  return coverage(input.draft).flatMap((row) => [
    requestRow(row, input),
    ...substituteRows(row, input),
  ])
}
