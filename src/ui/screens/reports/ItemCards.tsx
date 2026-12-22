import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { EAN13_MODULES, ean13Path } from '../../../domain/ean13'
import { categoriesOf } from '../../../domain/items'
import type { Item } from '../../../domain/types'
import { HOSPITAL_NAME, STORE_NAME } from '../../../app/nav'
import { Bdi } from '../../components/Bdi'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

const BAR_HEIGHT = 30

function Barcode({ item }: { readonly item: Item }) {
  const gtin = item.gtins.find((g) => ean13Path(g, BAR_HEIGHT) !== null)
  if (gtin === undefined) return null
  return (
    <figure className={styles.barcode}>
      {/* Seven empty modules each side: the quiet zone a scanner needs. */}
      <svg
        viewBox={`-7 0 ${EAN13_MODULES + 14} ${BAR_HEIGHT}`}
        role="img"
        aria-label={`باركود ${gtin}`}
      >
        <path d={ean13Path(gtin, BAR_HEIGHT) ?? ''} />
      </svg>
      <figcaption>
        <Bdi>{gtin}</Bdi>
      </figcaption>
    </figure>
  )
}

function IdCard({ item }: { readonly item: Item }) {
  const facts: readonly (readonly [string, string])[] = [
    ['الفئة', item.category],
    ['المقاس', item.size],
    ['الخامة', item.material],
    ['الوحدة', item.unit],
    ['كود الهيئة', item.authorityCode ?? ''],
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
          <p className={styles.idCode}>
            <Bdi>{item.code}</Bdi>
          </p>
        </div>
      </div>
      <dl>
        {facts
          .filter(([, value]) => value.trim() !== '')
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <Bdi>{value}</Bdi>
              </dd>
            </div>
          ))}
      </dl>
      <Barcode item={item} />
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
          <IdCard key={i.code} item={i} />
        ))}
      </ul>
    </ReportShell>
  )
}
