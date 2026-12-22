import { useMemo } from 'react'
import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { countOf } from '../../domain/arabicCount'
import { postedDocuments } from '../../domain/documents'
import { formatDay } from '../../domain/fieldInput'
import { Bdi } from '../components/Bdi'
import { DOCUMENT_ICONS } from './documentIcons'
import styles from './HomePanels.module.css'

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
                <path d={DOCUMENT_ICONS[d.kind]} />
              </svg>
              <span className={styles.text}>
                <b>{d.title}</b>
                <small>
                  {d.party} · {countOf(d.items, 'item')}
                  {d.cancelled ? <span className={styles.cancelled}> · ملغي</span> : null}
                </small>
              </span>
              <small>
                <Bdi>{formatDay(d.businessDate)}</Bdi>
              </small>
            </Link>
          </li>
        ))}
        <li>
          <Link to="/documents" className={styles.row}>
            <span className={styles.text}>كل المستندات</span>
          </Link>
        </li>
      </ul>
    </section>
  )
}
