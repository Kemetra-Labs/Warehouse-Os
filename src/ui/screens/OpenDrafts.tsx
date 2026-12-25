import { useState } from 'react'
import { Link } from 'react-router'
import { useData } from '../../data/DataProvider'
import { countOf } from '../../domain/arabicCount'
import { countedLines, scopeLabel } from '../../domain/count'
import styles from './OpenDrafts.module.css'
import { paperNo } from '../../domain/itemLabel'

/** "كمّل" and a chevron that points the way RTL reads on (towards the left). */
function Resume() {
  return (
    <span className={styles.go}>
      كمّل
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="M10 3L5 8l5 5" />
      </svg>
    </span>
  )
}

interface OpenDoc {
  readonly to: string
  readonly title: string
  readonly holds: string
}

/** With up to this many all are shown; with more, two and a button for the rest. */
const ALL_FIT = 3
const FIRST = 2

/** Everything left open, in one panel at the top of home (US2 scenario 6, US3). */
export function OpenWork() {
  const { issueBatches, receipts, counts } = useData()
  const [all, setAll] = useState(false)
  const docs: readonly OpenDoc[] = [
    ...issueBatches
      .filter((b) => b.status === 'draft')
      .map((b) => ({
        to: `/issue/${b.id}`,
        title: `دفعة صرف ${b.number} · ${b.rep || 'من غير مندوب'}`,
        holds: countOf(b.requested.length, 'item'),
      })),
    ...receipts
      .filter((r) => r.status === 'draft')
      .map((r) => ({
        to: `/receive/${r.id}`,
        title: `استلام · ${r.supplier || 'من غير شركة'}`,
        holds: `إذن ${paperNo(r.deliveryNo)} · ${countOf(r.lines.length, 'line')}`,
      })),
    ...counts
      .filter((c) => c.status === 'draft')
      .map((c) => ({
        to: `/count/${c.id}`,
        title: `جرد ${scopeLabel(c.scope)}`,
        holds: `اتعدّ ${countOf(countedLines(c.lines).length, 'item')}`,
      })),
  ]
  if (docs.length === 0) return null
  const shown = all || docs.length <= ALL_FIT ? docs : docs.slice(0, FIRST)

  return (
    <section className={styles.panel} aria-labelledby="open-work">
      <h2 id="open-work" className={styles.title}>
        شغل مفتوح
      </h2>
      <ul className={styles.list} aria-label="شغل مفتوح">
        {shown.map((d) => (
          <li key={d.to}>
            <Link to={d.to} className={styles.draft}>
              <span className={styles.draftTitle}>{d.title}</span>
              <small>{d.holds} · مسودة</small>
              <Resume />
            </Link>
          </li>
        ))}
      </ul>
      {shown.length < docs.length ? (
        <button type="button" className={styles.more} onClick={() => setAll(true)}>
          اعرض الكل ({docs.length})
        </button>
      ) : null}
    </section>
  )
}
