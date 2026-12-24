import { useEffect, useRef, useState } from 'react'
import type { CoverageRow, IssueDraft } from '../../domain/issue'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { itemLabel } from '../../domain/itemLabel'
import { ItemName, SizeBadge } from '../components/ItemName'
import { ItemPlace } from '../components/ItemPlace'
import { ItemThumb } from '../components/ItemThumb'
import { QtyStepper } from '../components/QtyStepper'
import styles from './IssueItemCard.module.css'
import { directLines, reasonOf, substitutesOf, sumQty } from './issueRows'

export interface IssueItemActions {
  readonly onQty: (itemCode: string, qty: number) => void
  readonly onQtyValid: (itemCode: string, valid: boolean) => void
  readonly onRemove: (itemCode: string) => void
  readonly onSubstitute: (itemCode: string) => void
  readonly onReason: (itemCode: string) => void
  readonly onDropSubstitute: (forItemCode: string, subItemCode: string) => void
}

export interface IssueItemCardProps {
  readonly row: CoverageRow
  readonly draft: IssueDraft
  readonly items: readonly Item[]
  /** The item's balance in the store, before this batch. */
  readonly balance: number
  /** Items whose lines go beyond the balance. */
  readonly overdrawn: ReadonlySet<string>
  /** Just added or counted: outlined in count blue and brought into view. */
  readonly last: boolean
  /** On a laptop: the item is a row of the table. */
  readonly desk?: boolean
  /** Enter in the quantity. */
  readonly onQtyEnter?: () => void
  /** A barcode was read into the quantity: it asks for its own item. */
  readonly onBarcode?: (text: string) => void
  readonly actions: IssueItemActions
}

type Coverage = 'covered' | 'short' | 'beyond'

function coverageOf(row: CoverageRow, beyond: boolean): Coverage {
  if (row.shortQty > 0) return 'short'
  return beyond ? 'beyond' : 'covered'
}

interface StateLineProps {
  readonly coverage: Coverage
  readonly row: CoverageRow
  readonly reason: string
  readonly onSubstitute: () => void
  readonly onReason: () => void
}

/** What still needs a decision, with the one action that settles it. A covered item says nothing. */
function StateLine({ coverage, row, reason, onSubstitute, onReason }: StateLineProps) {
  if (coverage === 'covered') return null
  if (coverage === 'short') {
    return (
      <div className={styles.state}>
        <p className={styles.short}>
          ناقص {row.shortQty}
          <span className={styles.hint}> · اتصرف منه {row.directQty}</span>
        </p>
        <Button onClick={onSubstitute}>هات بديل</Button>
      </div>
    )
  }
  return (
    <div className={styles.state}>
      <p className={styles.beyond}>
        الصرف أكتر من الرصيد{reason !== '' ? ` · السبب: ${reason}` : ''}
      </p>
      <Button onClick={onReason}>{reason !== '' ? 'تعديل السبب' : 'اكتب السبب'}</Button>
    </div>
  )
}

interface SubstitutesProps extends Pick<
  IssueItemCardProps,
  'draft' | 'items' | 'overdrawn' | 'actions'
> {
  readonly code: string
  readonly name: string
}

/** The substitutes given for an item, inside its card. */
function Substitutes({ code, name, draft, items, overdrawn, actions }: SubstitutesProps) {
  const subs = substitutesOf(draft, code)
  if (subs.length === 0) return null
  return (
    <ul className={styles.subs} aria-label={`البدائل عن ${name}`}>
      {subs.map((s) => {
        const sub = items.find((i) => i.code === s.itemCode)
        const reason = reasonOf(s.lines)
        const beyond = overdrawn.has(s.itemCode)
        return (
          <li key={s.itemCode} className={styles.sub} data-testid="substitute">
            <p className={styles.subName}>
              بديل: {sub ? <ItemName item={sub} /> : s.itemCode} · <b>{sumQty(s.lines)}</b> قطعة
              <span className={styles.meta}>
                {' '}
                · <Bdi>{s.itemCode}</Bdi>
                {sub ? <ItemPlace item={sub} /> : null}
              </span>
            </p>
            {beyond || reason !== '' ? (
              <p className={styles.beyond}>
                الصرف أكتر من الرصيد{reason !== '' ? ` · السبب: ${reason}` : ''}
              </p>
            ) : null}
            <div className={styles.subActions}>
              {beyond ? (
                <Button onClick={() => actions.onReason(s.itemCode)}>
                  {reason !== '' ? 'تعديل السبب' : 'اكتب السبب'}
                </Button>
              ) : null}
              <Button variant="danger" onClick={() => actions.onDropSubstitute(code, s.itemCode)}>
                إلغاء البديل
              </Button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** What the columns of the laptop's table are; each row says it again for a screen reader. */
export function IssueTableHead() {
  return (
    <div className={`${styles.deskRow} ${styles.deskHead}`} aria-hidden="true">
      <span>الصنف</span>
      <span>المقاس</span>
      <span>الرصيد</span>
      <span>المطلوب</span>
      <span>الحالة</span>
    </div>
  )
}

/**
 * One requested item as one line: name, size, page, balance and place, with −/+ beside them. Only an item
 * that needs a decision grows: short (with a substitute action), or beyond the balance (with a
 * reason action). Tapping the name shows the button that takes the item off the batch.
 */
export function IssueItemCard(props: IssueItemCardProps) {
  const { row, draft, items, balance, overdrawn, last, actions, desk = false } = props
  const code = row.itemCode
  const item = items.find((i) => i.code === code)
  const name = item ? itemLabel(item) : code
  const direct = directLines(draft, code)
  const coverage = coverageOf(row, overdrawn.has(code) && direct.length > 0)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLLIElement>(null)
  const remove = { label: `مسح ${name}`, run: () => actions.onRemove(code) }

  useEffect(() => {
    if (last) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [last, row.requestedQty])

  const state = (
    <StateLine
      coverage={coverage}
      row={row}
      reason={reasonOf(direct)}
      onSubstitute={() => actions.onSubstitute(code)}
      onReason={() => actions.onReason(code)}
    />
  )

  const title = (
    <button
      type="button"
      className={styles.title}
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      <span className={styles.name}>{item ? item.nameAr : code}</span>
      <span className={styles.meta}>
        {item ? (
          <>
            {desk ? null : <SizeBadge size={item.size} />} ص {item.page} ·{' '}
          </>
        ) : null}
        <Bdi>{code}</Bdi>
        {desk ? null : (
          <>
            {' '}
            ·{' '}
            <span className={styles.stock}>
              الرصيد <Bdi>{balance}</Bdi>
            </span>
          </>
        )}
        {item ? <ItemPlace item={item} /> : null}
      </span>
    </button>
  )

  return (
    <li
      ref={ref}
      className={`${styles.card} ${last ? styles.last : ''} ${desk ? styles.deskCard : ''}`}
      data-testid="issue-item"
      data-code={code}
      data-state={coverage}
      aria-label={name}
    >
      <div className={desk ? styles.deskRow : styles.head}>
        {desk ? (
          <div className={styles.deskItem}>
            <ItemThumb code={code} size="sm" keepPlace />
            {title}
          </div>
        ) : (
          title
        )}
        {desk ? (
          <>
            <span>{item ? <SizeBadge size={item.size} /> : null}</span>
            <span className={styles.balance}>
              <span className={styles.sr}>الرصيد </span>
              <Bdi>{balance}</Bdi>
            </span>
          </>
        ) : null}
        <QtyStepper
          value={row.requestedQty}
          label={`الكمية المطلوبة من ${name}`}
          onCommit={(qty) => actions.onQty(code, qty)}
          onValidChange={(valid) => actions.onQtyValid(code, valid)}
          remove={remove}
          onEnter={props.onQtyEnter}
          onBarcode={props.onBarcode}
        />
        {desk ? coverage === 'covered' ? <p className={styles.covered}>متغطي</p> : state : null}
      </div>
      {desk ? null : state}
      <Substitutes
        code={code}
        name={name}
        draft={draft}
        items={items}
        overdrawn={overdrawn}
        actions={actions}
      />
      {open ? (
        <Button variant="danger" onClick={remove.run}>
          امسح الصنف من الدفعة
        </Button>
      ) : null}
    </li>
  )
}
