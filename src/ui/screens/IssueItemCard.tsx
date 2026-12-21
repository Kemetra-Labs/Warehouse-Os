import { useEffect, useRef } from 'react'
import type { CoverageRow, IssueDraft } from '../../domain/issue'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { QtyStepper } from '../components/QtyStepper'
import { StatusDot, type DotState } from '../components/StatusDot'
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
  readonly actions: IssueItemActions
}

type Coverage = 'covered' | 'short' | 'beyond'

function coverageOf(row: CoverageRow, beyond: boolean): Coverage {
  if (row.shortQty > 0) return 'short'
  return beyond ? 'beyond' : 'covered'
}

const DOTS: Readonly<Record<Coverage, DotState>> = {
  covered: 'match',
  short: 'miss',
  beyond: 'warn',
}

const DOT_LABELS: Readonly<Record<Coverage, string>> = {
  covered: 'متغطّي',
  short: 'ناقص',
  beyond: 'أكتر من الرصيد',
}

interface StateLineProps {
  readonly coverage: Coverage
  readonly row: CoverageRow
  readonly reason: string
  readonly onSubstitute: () => void
  readonly onReason: () => void
}

/** What the item's coverage is, in words, with the one action that settles it. */
function StateLine({ coverage, row, reason, onSubstitute, onReason }: StateLineProps) {
  if (coverage === 'short') {
    return (
      <div className={styles.state}>
        <p className={styles.short}>
          ناقص {row.shortQty}
          <span className={styles.hint}> · هات بديل أو اصرف بالسالب</span>
        </p>
        <Button onClick={onSubstitute}>بديل</Button>
      </div>
    )
  }
  if (coverage === 'beyond') {
    return (
      <div className={styles.state}>
        <p className={styles.beyond}>
          الصرف أكتر من الرصيد{reason !== '' ? ` · السبب: ${reason}` : ''}
        </p>
        <Button onClick={onReason}>{reason !== '' ? 'تعديل السبب' : 'اكتب السبب'}</Button>
      </div>
    )
  }
  return (
    <div className={styles.state}>
      <p className={styles.covered}>
        متغطّي
        {row.substituteQty > 0 ? ` · ${row.substituteQty} منهم ببديل` : ''}
      </p>
    </div>
  )
}

/**
 * One requested item on step 2: its big stepper for what the permits ask, its coverage (covered,
 * short with a substitute action, or beyond the balance with a reason action), and the
 * substitutes given for it, right under it.
 */
export function IssueItemCard(props: IssueItemCardProps) {
  const { row, draft, items, balance, overdrawn, last, actions } = props
  const code = row.itemCode
  const item = items.find((i) => i.code === code)
  const name = item ? item.nameAr : code
  const direct = directLines(draft, code)
  const coverage = coverageOf(row, overdrawn.has(code) && direct.length > 0)
  const subs = substitutesOf(draft, code)
  const ref = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (last) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [last, row.requestedQty])

  return (
    <li
      ref={ref}
      className={`${styles.card} ${last ? styles.last : ''}`}
      data-testid="issue-item"
      data-state={coverage}
      aria-label={name}
    >
      <div className={styles.head}>
        <StatusDot state={DOTS[coverage]} label={DOT_LABELS[coverage]} />
        <div className={styles.title}>
          <strong className={styles.name}>{name}</strong>
          <span className={styles.meta}>
            {item ? <>ص {item.page} · </> : null}
            <Bdi>{code}</Bdi> · الرصيد {balance}
          </span>
        </div>
        <Button variant="danger" aria-label={`مسح ${name}`} onClick={() => actions.onRemove(code)}>
          مسح
        </Button>
      </div>
      <QtyStepper
        value={row.requestedQty}
        label={`الكمية المطلوبة من ${name}`}
        onCommit={(qty) => actions.onQty(code, qty)}
        onValidChange={(valid) => actions.onQtyValid(code, valid)}
        caption={<>مطلوب · اتصرف منه {row.directQty}</>}
      />
      <StateLine
        coverage={coverage}
        row={row}
        reason={reasonOf(direct)}
        onSubstitute={() => actions.onSubstitute(code)}
        onReason={() => actions.onReason(code)}
      />
      {subs.length > 0 ? (
        <ul className={styles.subs} aria-label={`البدائل عن ${name}`}>
          {subs.map((s) => {
            const sub = items.find((i) => i.code === s.itemCode)
            const reason = reasonOf(s.lines)
            const beyond = overdrawn.has(s.itemCode)
            return (
              <li key={s.itemCode} className={styles.sub} data-testid="substitute">
                <p className={styles.subName}>
                  بديل: {sub ? sub.nameAr : s.itemCode} · <b>{sumQty(s.lines)}</b> قطعة
                  <span className={styles.meta}>
                    {' '}
                    · <Bdi>{s.itemCode}</Bdi>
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
                  <Button
                    variant="danger"
                    onClick={() => actions.onDropSubstitute(code, s.itemCode)}
                  >
                    إلغاء البديل
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
    </li>
  )
}
