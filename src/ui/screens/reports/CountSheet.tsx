import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useLedger } from '../../../data/useLedger'
import { dailyCodes, scopeLabel } from '../../../domain/count'
import { categoriesOf, locationsOf } from '../../../domain/items'
import { Bdi } from '../../components/Bdi'
import { ItemPlace } from '../../components/ItemPlace'
import { SizeText } from '../../components/SizeText'
import { scopeRows } from '../count/scope'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

/** ورقة العدّ: the items shelf by shelf with an empty column to write in. The book balance is left out. */
export default function CountSheet() {
  const { rows: stock } = useLedger()
  const [params, setParams] = useSearchParams()
  const scope = params.get('scope') ?? ''
  const categories = useMemo(() => categoriesOf(stock.map((r) => r.item)), [stock])
  const rows = useMemo(() => scopeRows(stock, scope), [stock, scope])
  const placed = locationsOf(rows.map((r) => r.item)).length > 0

  return (
    <ReportShell
      title="ورقة عدّ"
      subtitle={`${scopeLabel(scope)} · ${rows.length} صنف${placed ? ' · مترتبة بالمكان' : ''}`}
      signatures={['اللي عدّ', 'اللي راجع']}
      back={{ to: '/count', label: 'الجرد' }}
      empty={rows.length === 0}
      portrait
      controls={
        <>
          <label className={styles.field}>
            <span>الفئة</span>
            <select
              value={scope}
              onChange={(e) => setParams({ scope: e.target.value }, { replace: true })}
            >
              <option value="">المخزن كله</option>
              {dailyCodes(scope) ? <option value={scope}>{scopeLabel(scope)}</option> : null}
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          {placed ? null : (
            <Link to="/items/locations">سجّل أماكن الأصناف عشان الورقة تترتب بيها</Link>
          )}
        </>
      }
    >
      <ul className={styles.cards} aria-label="أصناف ورقة العدّ">
        {rows.map(({ item }) => (
          <li key={item.code} className={styles.card}>
            <span className={styles.cardText}>
              <b>{item.nameAr}</b>
              <small>
                ص {item.page} · <Bdi>{item.code}</Bdi>
                <ItemPlace item={item} />
              </small>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table}>
        <thead>
          <tr>
            {placed ? <th scope="col">المكان</th> : null}
            <th scope="col">ص</th>
            <th scope="col">الكود</th>
            <th scope="col" className={styles.nameCol}>
              الصنف
            </th>
            <th scope="col">المقاس</th>
            <th scope="col" className={styles.blankCol}>
              العدد
            </th>
            <th scope="col" className={styles.blankCol}>
              ملاحظات
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item }) => (
            <tr key={item.code}>
              {placed ? (
                <td>
                  <bdi>{item.location}</bdi>
                </td>
              ) : null}
              <td>{item.page}</td>
              <td>
                <Bdi>{item.code}</Bdi>
              </td>
              <td className={styles.nameCol}>{item.nameAr}</td>
              <td>
                <SizeText size={item.size} />
              </td>
              <td />
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  )
}
