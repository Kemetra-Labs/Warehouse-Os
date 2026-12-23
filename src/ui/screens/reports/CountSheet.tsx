import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useLedger } from '../../../data/useLedger'
import { dailyCodes, scopeLabel } from '../../../domain/count'
import { categoriesOf } from '../../../domain/items'
import { Bdi } from '../../components/Bdi'
import { SizeText } from '../../components/SizeText'
import { scopeRows } from '../count/scope'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

/** ورقة العدّ: the items by page with an empty column to write in. The book balance is left out. */
export default function CountSheet() {
  const { rows: stock } = useLedger()
  const [params, setParams] = useSearchParams()
  const scope = params.get('scope') ?? ''
  const categories = useMemo(() => categoriesOf(stock.map((r) => r.item)), [stock])
  const rows = useMemo(() => scopeRows(stock, scope), [stock, scope])

  return (
    <ReportShell
      title="ورقة عدّ"
      subtitle={`${scopeLabel(scope)} · ${rows.length} صنف`}
      signatures={['اللي عدّ', 'اللي راجع']}
      back={{ to: '/count', label: 'الجرد' }}
      empty={rows.length === 0}
      portrait
      controls={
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
      }
    >
      <ul className={styles.cards} aria-label="أصناف ورقة العدّ">
        {rows.map(({ item }) => (
          <li key={item.code} className={styles.card}>
            <span className={styles.cardText}>
              <b>{item.nameAr}</b>
              <small>
                ص {item.page} · <Bdi>{item.code}</Bdi>
              </small>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table}>
        <thead>
          <tr>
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
