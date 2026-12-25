import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useSettlements } from '../../../data/SettlementsProvider'
import { countOf } from '../../../domain/arabicCount'
import { cairoToday } from '../../../domain/dates'
import { formatDay } from '../../../domain/fieldInput'
import { followShortages } from '../../../domain/missing'
import { formatMoney } from '../../../domain/money'
import { repeatedDeliveries } from '../../../domain/receipt'
import { supplierReturns } from '../../../domain/supplierReturn'
import {
  supplierKey,
  supplierStatements,
  totalDelivered,
  type Delivered,
  type Difference,
  type SupplierStatement,
} from '../../../domain/supplierStatement'
import { Bdi } from '../../components/Bdi'
import { SizeText } from '../../components/SizeText'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import styles from './Reports.module.css'
import { usePeriod } from './usePeriod'
import { paperNo } from '../../../domain/itemLabel'

const explain = `${styles.explain} ${styles.keep}`
const notice = `${styles.notice} ${styles.keep}`

function Totals({ of }: { readonly of: Delivered }) {
  return (
    <dl className={styles.totals}>
      <div>
        <dt>قطع في الفواتير</dt>
        <dd>{of.invoiced}</dd>
      </div>
      <div>
        <dt>قطع اتعدّت</dt>
        <dd>{of.counted}</dd>
      </div>
      <div>
        <dt>قطع ناقصة</dt>
        <dd>{of.short}</dd>
      </div>
      <div>
        <dt>قيمة الناقص (ج)</dt>
        <dd>
          <Bdi>{formatMoney(of.shortMinor)}</Bdi>
        </dd>
      </div>
    </dl>
  )
}

interface Row extends Delivered {
  readonly key: string
  readonly title: ReactNode
  readonly detail: ReactNode
}

const SORTS: SortColumns<Row> = {
  invoiced: (r) => r.invoiced,
  counted: (r) => r.counted,
  short: (r) => r.short,
  over: (r) => r.over,
  value: (r) => r.invoicedMinor,
  shortValue: (r) => r.shortMinor,
}

/** The companies, or the receipts of one: cards on the phone, a table on the desk and on paper. */
function Rows(props: {
  readonly label: string
  readonly titleHead: string
  readonly detailHead: string
  readonly rows: readonly Row[]
  readonly total: Delivered
}) {
  const { label, titleHead, detailHead, rows, total } = props
  const { sorted, head } = useSort(SORTS)
  return (
    <>
      <ul className={styles.cards} aria-label={label}>
        {rows.map((r) => (
          <li key={r.key} className={styles.card}>
            <span className={styles.cardText}>
              <b>{r.title}</b>
              <small>{r.detail}</small>
              <small>
                الفاتورة {r.invoiced}، اتعدّ {r.counted}
                {r.over > 0 ? `، زيادة ${r.over}` : ''}
                {r.short > 0 ? (
                  <>
                    {' '}
                    · قيمة الناقص <Bdi>{formatMoney(r.shortMinor)}</Bdi> ج
                  </>
                ) : null}
              </small>
            </span>
            <span className={styles.ask}>
              <small>ناقص</small>
              <strong>{r.short}</strong>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col" className={styles.nameCol}>
              {titleHead}
            </th>
            <th scope="col">{detailHead}</th>
            <SortTh {...head('invoiced')} numbers>
              في الفاتورة
            </SortTh>
            <SortTh {...head('counted')} numbers>
              اتعدّ
            </SortTh>
            <SortTh {...head('short')} numbers>
              ناقص
            </SortTh>
            <SortTh {...head('over')} numbers>
              زيادة
            </SortTh>
            <SortTh className={styles.money} {...head('value')} numbers>
              قيمة الفاتورة
            </SortTh>
            <SortTh className={styles.money} {...head('shortValue')} numbers>
              قيمة الناقص (ج)
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {sorted(rows).map((r, i) => (
            <tr key={r.key}>
              <td>{i + 1}</td>
              <td className={styles.nameCol}>{r.title}</td>
              <td>{r.detail}</td>
              <td>{r.invoiced}</td>
              <td>{r.counted}</td>
              <td className={styles.strong}>{r.short}</td>
              <td>{r.over}</td>
              <td className={styles.money}>{formatMoney(r.invoicedMinor)}</td>
              <td className={`${styles.strong} ${styles.money}`}>{formatMoney(r.shortMinor)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              الإجمالي
            </th>
            <td>{total.invoiced}</td>
            <td>{total.counted}</td>
            <td>{total.short}</td>
            <td>{total.over}</td>
            <td className={styles.money}>{formatMoney(total.invoicedMinor)}</td>
            <td className={styles.money}>{formatMoney(total.shortMinor)}</td>
          </tr>
        </tfoot>
      </table>
    </>
  )
}

const papersOf = (r: { readonly deliveryNo: string; readonly invoiceNo: string }): string =>
  `إذن ${paperNo(r.deliveryNo)} · فاتورة ${paperNo(r.invoiceNo)}`

/** Line by line, what the company is asked for: the item, how many, and what was written about it. */
function Differences({ rows }: { readonly rows: readonly Difference[] }) {
  const { items } = useData()
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const label = 'أصناف فيها فرق'
  const nameOf = (code: string): ReactNode => {
    const item = byCode.get(code)
    return (
      <>
        <Link to={`/items/${code}`}>{item?.nameAr ?? code}</Link>
        {item && item.size !== '' ? (
          <>
            {' '}
            · <SizeText size={item.size} />
          </>
        ) : null}
      </>
    )
  }
  const differenceOf = (d: Difference): string =>
    d.short > 0 ? `ناقص ${d.short}` : `زيادة ${d.over}`
  return (
    <>
      <ul className={styles.cards} aria-label={label}>
        {rows.map((d) => (
          <li key={`${d.receiptId}-${d.n}`} className={styles.card}>
            <span className={styles.cardText}>
              <b>{nameOf(d.itemCode)}</b>
              <small>
                {papersOf(d)} · {formatDay(d.day)}
              </small>
              <small>
                الفاتورة {d.invoiced}، اتعدّ {d.counted}
                {d.reason === '' ? '' : ` · ${d.reason}`}
              </small>
            </span>
            <span className={styles.ask}>
              <small>{differenceOf(d)}</small>
              <strong>
                <Bdi>{formatMoney(d.shortMinor + d.overMinor)}</Bdi>
              </strong>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col">الكود</th>
            <th scope="col" className={styles.nameCol}>
              الصنف
            </th>
            <th scope="col">الإذن والفاتورة</th>
            <th scope="col">التاريخ</th>
            <th scope="col">في الفاتورة</th>
            <th scope="col">اتعدّ</th>
            <th scope="col">الفرق</th>
            <th scope="col">السعر</th>
            <th scope="col">قيمة الفرق (ج)</th>
            <th scope="col">السبب</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => (
            <tr key={`${d.receiptId}-${d.n}`}>
              <td>{i + 1}</td>
              <td>
                <Bdi>{d.itemCode}</Bdi>
              </td>
              <td className={styles.nameCol}>{nameOf(d.itemCode)}</td>
              <td>{papersOf(d)}</td>
              <td>{formatDay(d.day)}</td>
              <td>{d.invoiced}</td>
              <td>{d.counted}</td>
              <td className={styles.strong}>{differenceOf(d)}</td>
              <td>{formatMoney(d.priceMinor)}</td>
              <td className={styles.strong}>{formatMoney(d.shortMinor + d.overMinor)}</td>
              <td>{d.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** The permits of what went back to the company in the period. */
function Returns({ of }: { readonly of: SupplierStatement }) {
  const label = 'مرتجع للشركة'
  const link = (p: SupplierStatement['returns'][number]): ReactNode => (
    <Link to={`/company-return/${p.id}`}>إذن مرتجع {p.number}</Link>
  )
  return (
    <>
      <ul className={styles.cards} aria-label={label}>
        {of.returns.map((p) => (
          <li key={p.id} className={styles.card}>
            <span className={styles.cardText}>
              <b>{link(p)}</b>
              <small>
                {formatDay(p.day)} · {p.reason}
              </small>
              <small>
                القيمة <Bdi>{formatMoney(p.valueMinor)}</Bdi> ج
              </small>
            </span>
            <span className={styles.ask}>
              <small>قطع</small>
              <strong>{p.pieces}</strong>
            </span>
          </li>
        ))}
      </ul>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col" className={styles.nameCol}>
              الإذن
            </th>
            <th scope="col">التاريخ</th>
            <th scope="col">السبب</th>
            <th scope="col">قطع</th>
            <th scope="col">القيمة (ج)</th>
          </tr>
        </thead>
        <tbody>
          {of.returns.map((p, i) => (
            <tr key={p.id}>
              <td>{i + 1}</td>
              <td className={styles.nameCol}>{link(p)}</td>
              <td>{formatDay(p.day)}</td>
              <td>{p.reason}</td>
              <td>{p.pieces}</td>
              <td>{formatMoney(p.valueMinor)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={4}>
              الإجمالي
            </th>
            <td>{of.returnedPieces}</td>
            <td>{formatMoney(of.returnedMinor)}</td>
          </tr>
        </tfoot>
      </table>
    </>
  )
}

/** What the value of the shortage does not say: read before the company is asked for it. */
function Notices({ of }: { readonly of: readonly SupplierStatement[] }) {
  const { receipts } = useData()
  const twice = useMemo(() => {
    const shown = new Set(of.flatMap((s) => s.receipts.map((r) => r.id)))
    return repeatedDeliveries(receipts).filter((d) => d.receipts.some((r) => shown.has(r.id)))
  }, [of, receipts])
  const unpriced = of
    .flatMap((s) => s.differences)
    .filter((d) => d.short > 0 && d.priceMinor === 0)
    .reduce((n, d) => n + d.short, 0)
  const over = totalDelivered(of)
  return (
    <>
      {twice.length > 0 ? (
        <p className={notice}>
          الكشف مش نهائي: إذن متسجّل أكتر من مرة، فالناقص بتاعه ممكن يكون محسوب مرتين (
          {twice.map((d, i) => (
            <span key={d.receipts.map((r) => r.id).join()}>
              {i > 0 ? '، ' : ''}
              إذن <Bdi>{d.deliveryNo}</Bdi>
            </span>
          ))}
          ). الغي الزيادة من الصفحة الرئيسية قبل ما حد يوقّع.
        </p>
      ) : null}
      {unpriced > 0 ? (
        <p className={notice}>
          في {unpriced} قطعة ناقصة سعرها مكتوب صفر، فقيمتها مش داخلة في قيمة الناقص.
        </p>
      ) : null}
      {over.over > 0 ? (
        <p className={notice}>
          وفي {over.over} قطعة جت زيادة عن الفاتورة، بقيمة {formatMoney(over.overMinor)} ج. دي مش
          مخصومة من قيمة الناقص.
        </p>
      ) : null}
    </>
  )
}

function Statement({ of }: { readonly of: SupplierStatement }) {
  return (
    <>
      {of.spellings.length > 0 ? (
        <p className={explain}>الاسم مكتوب كمان: {of.spellings.join('، ')}. اتحسبوا شركة واحدة.</p>
      ) : null}
      <h2 className={styles.h3}>الأصناف اللي فيها فرق</h2>
      {of.differences.length > 0 ? (
        <Differences rows={of.differences} />
      ) : (
        <p className={explain}>
          {of.receipts.length > 0
            ? 'كل اللي اتعدّ مطابق للفواتير في المدة دي.'
            : 'مفيش استلامات من الشركة في المدة دي.'}
        </p>
      )}
      {of.returns.length > 0 ? (
        <>
          <h2 className={styles.h3}>مرتجع للشركة</h2>
          <Returns of={of} />
        </>
      ) : null}
      <h2 className={styles.h3}>الأذون</h2>
      <Rows
        label="أذون الشركة"
        titleHead="الإذن"
        detailHead="الفاتورة والتاريخ"
        total={of}
        rows={of.receipts.map((r) => ({
          ...r,
          key: r.id,
          title: <Link to={`/receive/${r.id}`}>إذن {paperNo(r.deliveryNo)}</Link>,
          detail: `فاتورة ${paperNo(r.invoiceNo)} · ${formatDay(r.day)}`,
        }))}
      />
    </>
  )
}

/** كشف حساب الشركة: every company of the period, or one with its shortages and receipts. */
export default function SupplierAccount() {
  const { receipts, movements } = useData()
  const { settlements } = useSettlements()
  const { from, to, params, set, fields } = usePeriod(`${cairoToday().slice(0, 7)}-01`)
  const name = params.get('name') ?? ''
  const returns = useMemo(() => supplierReturns(movements), [movements])
  const companies = useMemo(
    () => supplierStatements({ receipts, returns, from, to }),
    [receipts, returns, from, to],
  )
  // Every company ever received from, so that a quiet month does not take the chosen one off.
  const everyone = useMemo(
    () => supplierStatements({ receipts, returns, from: '0000', to: '9999' }),
    [receipts, returns],
  )
  const key = name === '' ? null : supplierKey(name)
  const chosen = companies.find((c) => c.key === key)
  const known = everyone.find((c) => c.key === key)
  const shownName = known?.name ?? name
  const listed = useMemo(() => (chosen ? [chosen] : companies), [chosen, companies])
  const empty = key === null ? companies.length === 0 : !chosen
  const total = chosen ?? totalDelivered(companies)
  const returnedMinor = listed.reduce((n, c) => n + c.returnedMinor, 0)
  // Of the shortages of the receipts listed here, what was closed since and what is still owed.
  const shortages = useMemo(() => followShortages(receipts, settlements), [receipts, settlements])
  const followed = useMemo(() => {
    const ids = new Set(listed.flatMap((c) => c.receipts.map((r) => r.id)))
    return shortages.filter((s) => ids.has(s.receiptId))
  }, [shortages, listed])
  const stillOwed = followed.reduce((n, s) => n + s.remaining, 0)
  const closedLater = followed.reduce((n, s) => n + s.short - s.remaining, 0)
  const missingLink =
    key === null
      ? '/reports/missing'
      : `/reports/missing?${new URLSearchParams({ name: shownName }).toString()}`
  const linkTo = (company: string): string =>
    `?${new URLSearchParams({ name: company, from, to }).toString()}`

  return (
    <ReportShell
      title="كشف حساب الشركة"
      subtitle={`${key === null ? 'كل الشركات' : shownName} · من ${formatDay(from)} لحد ${formatDay(to)}`}
      signatures={
        key === null ? ['أمين المخزن', 'المراجع'] : ['أمين المخزن', 'مندوب الشركة', 'المراجع']
      }
      empty={empty}
      controls={
        <>
          <label className={styles.field}>
            <span>الشركة</span>
            <select value={shownName} onChange={(e) => set({ name: e.target.value })}>
              <option value="">كل الشركات</option>
              {key !== null && !known ? <option value={name}>{name}</option> : null}
              {everyone.map((c) => (
                <option key={c.key} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {fields}
        </>
      }
    >
      {empty ? (
        <p className={styles.empty}>
          مفيش استلامات معتمدة ولا مرتجع على التطبيق {key === null ? '' : `من ${shownName} `}في
          المدة دي.
        </p>
      ) : (
        <>
          <Totals of={total} />
          <HowCounted onPaper>
            المدة بتاريخ الاستلام، والقيمة بسعر الفاتورة. الاستلام اللي اتلغى واتصلّح بيتحسب بيوم
            النسخة الجديدة. الملغي وملف الإكسيل القديم مش محسوبين.
          </HowCounted>
          {total.short > 0 ? (
            <p className={styles.explain}>
              {closedLater > 0
                ? `اتقفل من الناقص ده ${countOf(closedLater, 'piece')} بعد كده. `
                : ''}
              <Link to={missingLink}>
                تابع الناقص ({countOf(stillOwed, 'piece')} لسه مستنية من الاستلامات دي)
              </Link>
            </p>
          ) : null}
          <Notices of={listed} />
          {returnedMinor > 0 ? (
            <p className={notice}>
              مرتجع للشركة في المدة دي بقيمة <Bdi>{formatMoney(returnedMinor)}</Bdi> ج، بالسعر وقت
              المرتجع. ومش مخصوم من قيمة الناقص.
            </p>
          ) : null}
          {chosen ? (
            <Statement of={chosen} />
          ) : (
            <Rows
              label="الشركات"
              titleHead="الشركة"
              detailHead="الأذون"
              total={total}
              rows={companies.map((c) => ({
                ...c,
                title: <Link to={linkTo(c.name)}>{c.name}</Link>,
                detail: [
                  `أذون: ${c.receipts.length}`,
                  c.spellings.length > 0 ? `مكتوب كمان: ${c.spellings.join('، ')}` : '',
                ]
                  .filter((t) => t !== '')
                  .join(' · '),
              }))}
            />
          )}
        </>
      )}
    </ReportShell>
  )
}
