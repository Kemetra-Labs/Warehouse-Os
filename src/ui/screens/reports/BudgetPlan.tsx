import { Link } from 'react-router'
import type { BudgetPlan, PlannedRow } from '../../../domain/budget'
import { parsePriceInput } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { replaceOnType } from '../../components/replaceOnType'
import styles from './Reports.module.css'

/** Past this a number is no budget, and piastres stop being exact. */
const MAX_BUDGET = 1e13

export type Budget = number | 'none' | 'bad'

/** What is typed for a budget, in piastres. Nothing is a budget too: buy nothing. */
export function readBudget(text: string): Budget {
  if (text.trim() === '') return 'none'
  const minor = parsePriceInput(text)
  return minor === null || minor > MAX_BUDGET ? 'bad' : minor
}

export function BudgetField(props: {
  readonly text: string
  readonly onChange: (text: string) => void
}) {
  const { text, onChange } = props
  const bad = readBudget(text) === 'bad'
  return (
    <label className={styles.field}>
      <span>الميزانية بالجنيه</span>
      <input
        type="text"
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        placeholder="من غير حد"
        aria-invalid={bad}
        aria-describedby={bad ? 'budget-wrong' : undefined}
        value={text}
        onFocus={replaceOnType}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

/**
 * Where the money goes. The plan is always over every company's items: `company` shows its part.
 * Never on a paper of one company, which can go to it.
 */
export function BudgetTotals(props: {
  readonly plan: BudgetPlan
  readonly company: string
  readonly companyMinor: number
}) {
  const { plan, company, companyMinor } = props
  const figures = [
    ['الميزانية', plan.budgetMinor],
    ['قيمة الشراء', plan.spentMinor],
    ['الباقي', plan.remainingMinor],
  ] as const
  return (
    <dl
      className={`${styles.totals} ${styles.budget} ${company === '' ? styles.keep : ''}`}
      aria-label="ملخص الميزانية"
    >
      {figures.map(([label, minor]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <Bdi>{formatMoney(minor)}</Bdi>
          </dd>
        </div>
      ))}
      <div className={styles.wideTotal}>
        <dt>
          {company === ''
            ? `ناقص عشان نجيب كل المطلوب${plan.unpriced.length > 0 ? '، غير اللي مالوش سعر' : ''}`
            : `نصيب ${company} من الشراء`}
        </dt>
        <dd>
          <Bdi>{formatMoney(company === '' ? plan.shortMinor : companyMinor)}</Bdi>
        </dd>
      </div>
    </dl>
  )
}

/** What is needed and the money does not reach, or has no price to count with. */
export function LeftOut(props: {
  readonly left: readonly PlannedRow[]
  readonly unpriced: readonly PlannedRow[]
  /** One company's list: not for the paper that can go to it. */
  readonly screenOnly: boolean
}) {
  const { left, unpriced, screenOnly } = props
  const groups = [
    ['budget-left', 'الميزانية ما وصلتلوش', left],
    ['budget-unpriced', 'من غير سعر، فمش محسوب', unpriced],
  ] as const
  return groups.map(([id, title, rows]) =>
    rows.length === 0 ? null : (
      <section
        key={id}
        className={`${styles.group} ${screenOnly ? styles.screenOnly : ''}`}
        // The signatures' last lines are looked for above it.
        data-screen-only={screenOnly ? true : undefined}
        aria-labelledby={id}
      >
        <h2 id={id} className={styles.h2}>
          {title} <b>{rows.length}</b>
        </h2>
        <ul className={styles.plain} aria-label={title}>
          {rows.map((r) => (
            <li key={r.item.code}>
              <Link to={`/items/${r.item.code}`} className={styles.card}>
                <span className={styles.cardText}>
                  <b>
                    <ItemName item={r.item} />
                  </b>
                  <small>
                    <Bdi>{r.item.code}</Bdi> · الرصيد <Bdi>{r.balance}</Bdi> · في الشهر {r.monthly}
                    {r.onTheWay > 0 ? ` · في الطريق ${r.onTheWay}` : ''}
                    {r.item.priceMinor > 0 ? (
                      <>
                        {' '}
                        · القطعة <Bdi>{formatMoney(r.item.priceMinor)}</Bdi> ج
                      </>
                    ) : null}
                  </small>
                </span>
                <span className={styles.ask}>
                  <small>محتاج</small>
                  <strong>{r.needed}</strong>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    ),
  )
}
