import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { formatMoney } from '../../../domain/money'
import { reorderList } from '../../../domain/reports'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { downloadReorder } from '../exportActions'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

const COVERS = [1, 2, 3, 6, 12]
const DEFAULT_COVER = 3
const coverLabel = (n: number): string =>
  n === 1 ? 'شهر' : n === 2 ? 'شهرين' : n > 10 ? `${n} شهر` : `${n} شهور`

/** كشف الطلبات: what is out or low, and how much to ask for. */
export default function Reorder() {
  const { movements } = useData()
  const { rows: stock, months } = useLedger()
  const [params, setParams] = useSearchParams()
  const asked = Number(params.get('cover'))
  const cover = COVERS.includes(asked) ? asked : DEFAULT_COVER
  const rows = useMemo(
    () => reorderList(stock, movements, months, cover),
    [stock, movements, months, cover],
  )
  const pieces = rows.reduce((n, r) => n + r.suggested, 0)
  const value = rows.reduce((n, r) => n + r.valueMinor, 0)

  return (
    <ReportShell
      title="كشف الطلبات"
      subtitle={`الأصناف النافدة واللي وصلت حد الطلب · تغطية ${coverLabel(cover)}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={rows.length === 0}
      onDownload={() => downloadReorder({ rows, cover: coverLabel(cover) })}
      controls={
        <label className={styles.field}>
          <span>الكمية تكفي</span>
          <select
            value={cover}
            onChange={(e) => setParams({ cover: e.target.value }, { replace: true })}
          >
            {COVERS.map((n) => (
              <option key={n} value={n}>
                {coverLabel(n)}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {rows.length === 0 ? (
        <p className={styles.empty}>مفيش أصناف محتاجة طلب دلوقتي.</p>
      ) : (
        <>
          <p className={styles.explain}>
            الكمية المقترحة = متوسط المطلوب في الشهر × المدة، ناقص الرصيد. الصنف اللي اتصرف بداله
            بديل محسوب عليه هو، مش على البديل.
          </p>
          <ul className={styles.cards} aria-label="كشف الطلبات">
            {rows.map((r) => (
              <li key={r.item.code}>
                <Link to={`/items/${r.item.code}`} className={styles.card}>
                  <span className={styles.cardText}>
                    <b>
                      <ItemName item={r.item} />
                    </b>
                    <small>
                      <Bdi>{r.item.code}</Bdi> · الرصيد <Bdi>{r.balance}</Bdi> · حد الطلب{' '}
                      {r.reorder} · في الشهر {r.monthly}
                    </small>
                  </span>
                  <span className={styles.ask}>
                    <small>اطلب</small>
                    <strong>{r.suggested}</strong>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">م</th>
                <th scope="col">ص</th>
                <th scope="col">الكود</th>
                <th scope="col" className={styles.nameCol}>
                  الصنف
                </th>
                <th scope="col">المقاس</th>
                <th scope="col">الشركة</th>
                <th scope="col">الرصيد</th>
                <th scope="col">حد الطلب</th>
                <th scope="col">المطلوب في الشهر</th>
                <th scope="col">الكمية المقترحة</th>
                <th scope="col">السعر</th>
                <th scope="col">القيمة</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.item.code}>
                  <td>{i + 1}</td>
                  <td>{r.item.page}</td>
                  <td>
                    <Bdi>{r.item.code}</Bdi>
                  </td>
                  <td className={styles.nameCol}>
                    <Link to={`/items/${r.item.code}`}>{r.item.nameAr}</Link>
                  </td>
                  <td>
                    <Bdi>{r.item.size}</Bdi>
                  </td>
                  <td>{r.item.supplier}</td>
                  <td>
                    <Bdi>{r.balance}</Bdi>
                  </td>
                  <td>{r.reorder}</td>
                  <td>{r.monthly}</td>
                  <td className={styles.strong}>{r.suggested}</td>
                  <td>
                    <Bdi>{formatMoney(r.item.priceMinor)}</Bdi>
                  </td>
                  <td>
                    <Bdi>{formatMoney(r.valueMinor)}</Bdi>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={9}>
                  الإجمالي
                </th>
                <td>{pieces}</td>
                <td />
                <td>
                  <Bdi>{formatMoney(value)}</Bdi>
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </ReportShell>
  )
}
