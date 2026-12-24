import { countOf } from '../../domain/arabicCount'
import { formatDay } from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import type { CompanyPrice } from '../../domain/prices'
import { Bdi } from '../components/Bdi'
import styles from './CompanyPrices.module.css'

/** "في 12 يوم", or the same day. */
export const inDays = (days: number): string =>
  days <= 0 ? 'في نفس اليوم' : `في ${countOf(days, 'day')}`

/**
 * What each company last asked for one item, the cheapest first, and how long it usually takes.
 * Nothing with fewer than two companies: there is nothing to compare.
 */
export function CompanyPrices({
  prices,
  usualDays,
  label = 'السعر عند كل شركة',
}: {
  readonly prices: readonly CompanyPrice[]
  /** By company, as `supplierKey` has it. */
  readonly usualDays: ReadonlyMap<string, number>
  readonly label?: string
}) {
  const [first, second] = prices
  if (!first || !second) return null
  return (
    <ul className={styles.list} aria-label={label}>
      {prices.map((p) => {
        const days = usualDays.get(p.key)
        return (
          <li key={p.key}>
            <span>
              {p.name}{' '}
              {p === first && first.priceMinor < second.priceMinor ? (
                <b className={styles.best}>الأرخص</b>
              ) : null}
            </span>
            <b>
              <Bdi>{formatMoney(p.priceMinor)}</Bdi>
            </b>
            <small>
              آخر سعر يوم {formatDay(p.day)}
              {days === undefined ? '' : ` · بتوصّل عادةً ${inDays(days)}`}
            </small>
          </li>
        )
      })}
    </ul>
  )
}
