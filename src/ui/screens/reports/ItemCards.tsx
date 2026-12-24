import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { code128Path } from '../../../domain/code128'
import { EAN13_MODULES, ean13Path } from '../../../domain/ean13'
import { categoriesOf } from '../../../domain/items'
import { findByGtin } from '../../../domain/search'
import type { Item } from '../../../domain/types'
import { HOSPITAL_NAME, STORE_NAME } from '../../../app/nav'
import { Bdi } from '../../components/Bdi'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

const BAR_HEIGHT = 30

/** The empty modules each side that a scanner needs: seven for EAN-13, ten for Code 128. */
const QUIET = { ean13: 7, code128: 10 } as const

/**
 * The item's own barcode, or its code as bars when it has none or another item shares it: a card
 * names one item.
 */
function barsOf(
  item: Item,
  items: readonly Item[],
): { text: string; path: string; modules: number; quiet: number } | null {
  for (const text of item.gtins) {
    const path = ean13Path(text, BAR_HEIGHT)
    if (path !== null && findByGtin(items, text).length === 1)
      return { text, path, modules: EAN13_MODULES, quiet: QUIET.ean13 }
  }
  const own = code128Path(item.code, BAR_HEIGHT)
  return own === null ? null : { text: item.code, ...own, quiet: QUIET.code128 }
}

interface CardProps {
  readonly item: Item
  /** The whole store, to tell a barcode that two items share. */
  readonly items: readonly Item[]
}

function Barcode({ item, items }: CardProps) {
  const bars = barsOf(item, items)
  if (bars === null) return null
  return (
    <figure className={styles.barcode}>
      <svg
        viewBox={`-${bars.quiet} 0 ${bars.modules + 2 * bars.quiet} ${BAR_HEIGHT}`}
        role="img"
        aria-label={`باركود ${bars.text}`}
      >
        <path d={bars.path} />
      </svg>
      <figcaption>
        <Bdi>{bars.text}</Bdi>
      </figcaption>
    </figure>
  )
}

function IdCard({ item, items }: CardProps) {
  const facts: readonly (readonly [string, string])[] = [
    ['الكود', item.code],
    ['الفئة', item.category],
    ['المقاس', item.size],
    ['الخامة', item.material],
    ['الوحدة', item.unit],
    ['كود الهيئة', item.authorityCode ?? ''],
    ['المكان', item.location ?? ''],
  ]
  return (
    <li className={styles.idCard}>
      <p className={styles.idTop}>
        {HOSPITAL_NAME} · {STORE_NAME}
      </p>
      <div className={styles.idMain}>
        <p className={styles.idPage}>
          <small>ص</small>
          <b>{item.page}</b>
        </p>
        <div>
          <h2>{item.nameAr}</h2>
          {item.nameEn === '' ? null : <p dir="ltr">{item.nameEn}</p>}
        </div>
      </div>
      <dl>
        {facts
          .filter(([, value]) => value.trim() !== '')
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{label === 'المكان' ? <bdi>{value}</bdi> : <Bdi>{value}</Bdi>}</dd>
            </div>
          ))}
      </dl>
      <Barcode item={item} items={items} />
    </li>
  )
}

/** كارت تعريف الصنف: a card for the shelf, for one item, a category or the whole store. */
export default function ItemCards() {
  const { items } = useData()
  const [params, setParams] = useSearchParams()
  const code = params.get('code') ?? ''
  const category = params.get('cat') ?? ''
  const active = useMemo(
    () => items.filter((i) => i.active).sort((a, b) => a.page - b.page),
    [items],
  )
  const shown = active.filter(
    (i) => (code === '' || i.code === code) && (category === '' || i.category === category),
  )
  return (
    <ReportShell
      title="كروت تعريف الأصناف"
      subtitle={`${shown.length} كارت · 8 في الورقة`}
      empty={shown.length === 0}
      portrait
      bare
      controls={
        <>
          <label className={styles.field}>
            <span>الفئة</span>
            <select
              value={category}
              onChange={(e) =>
                setParams(e.target.value === '' ? {} : { cat: e.target.value }, { replace: true })
              }
            >
              <option value="">كل الفئات</option>
              {categoriesOf(active).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>الصنف</span>
            <select
              value={code}
              onChange={(e) =>
                setParams(e.target.value === '' ? {} : { code: e.target.value }, { replace: true })
              }
            >
              <option value="">كل الأصناف</option>
              {active.map((i) => (
                <option key={i.code} value={i.code}>
                  {i.code} · {i.nameAr}
                </option>
              ))}
            </select>
          </label>
        </>
      }
    >
      <ul className={styles.idCards} aria-label="الكروت">
        {shown.map((i) => (
          <IdCard key={i.code} item={i} items={items} />
        ))}
      </ul>
    </ReportShell>
  )
}
