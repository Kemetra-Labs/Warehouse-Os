import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { postedDocuments } from '../../domain/documents'
import { formatDay } from '../../domain/fieldInput'
import { Bdi } from '../components/Bdi'
import styles from './HomePanels.module.css'

const ICONS = {
  receipt: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  issue: 'M12 20V8M6 14l6-6 6 6M4 4h16',
  count: 'M5 4h14v16H5zM8 12l3 3 5-6',
}

/** The last documents posted: to reopen, print or check what was just done. */
export function LatestDocuments({ max }: { readonly max: number }) {
  const { receipts, issueBatches, counts } = useData()
  const latest = useMemo(
    () => postedDocuments(receipts, issueBatches, counts).slice(0, max),
    [receipts, issueBatches, counts, max],
  )
  if (latest.length === 0) return null
  return (
    <section className={styles.panel} aria-labelledby="latest-documents">
      <h2 id="latest-documents" className={styles.title}>
        آخر المستندات
      </h2>
      <ul className={styles.rows}>
        {latest.map((d) => (
          <li key={d.key}>
            <Link to={d.link} className={styles.row}>
              <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true" focusable="false">
                <path d={ICONS[d.kind]} />
              </svg>
              <span className={styles.text}>
                <b>{d.title}</b>
                <small>
                  {d.party} · {d.items} صنف
                  {d.cancelled ? <span className={styles.cancelled}> · ملغي</span> : null}
                </small>
              </span>
              <small>
                <Bdi>{formatDay(d.businessDate)}</Bdi>
              </small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
