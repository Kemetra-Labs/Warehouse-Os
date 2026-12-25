import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useOrders } from '../../../data/OrdersProvider'
import { usePastOrders } from '../../../data/PastOrdersProvider'
import { deleteOrder, saveOrders } from '../../../data/repos/orders'
import { useLedger } from '../../../data/useLedger'
import { daysAgo } from '../../../domain/arabicCount'
import { planBudget, type PlannedRow } from '../../../domain/budget'
import { formatDay, formatPriceInput } from '../../../domain/fieldInput'
import { formatMoney } from '../../../domain/money'
import {
  daysBetween,
  onTheWay,
  orderFor,
  putAway,
  replacedOrders,
  type OnTheWay,
  type StillToCome,
} from '../../../domain/orders'
import { companyPrices, type CompanyPrice } from '../../../domain/prices'
import { reorderList } from '../../../domain/reports'
import { supplierKey } from '../../../domain/supplierStatement'
import type { Item } from '../../../domain/types'
import { Bdi } from '../../components/Bdi'
import { Button } from '../../components/Button'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { useCompanyDays } from '../useCompanyDays'
import { downloadReorder } from '../exportActions'
import { BudgetField, BudgetTotals, LeftOut, readBudget } from './BudgetPlan'
import { EditOrder, OrderSheet, type Asked } from './OrderSheets'
import { HowCounted } from './HowCounted'
import { ReportShell } from './ReportShell'
import { SortTh, useSort, type SortColumns } from './sort'
import { useCairoToday } from '../../useCairoToday'
import styles from './Reports.module.css'

const COVERS = [1, 2, 3, 6, 12]
const DEFAULT_COVER = 3
const coverLabel = (n: number): string =>
  n === 1 ? 'شهر' : n === 2 ? 'شهرين' : n > 10 ? `${n} شهر` : `${n} شهور`

/** Pieces ordered over the budget on this visit, and what they took off it. */
interface Paid {
  readonly qty: number
  readonly cost: number
}

interface Coming extends OnTheWay {
  readonly item: Item
}

/** What was ordered and has not come whole. On paper too: it says why an item is not asked for. */
function OnTheWayList(props: {
  readonly rows: readonly Coming[]
  readonly today: string
  readonly onEdit: (row: Coming) => void
}) {
  const { rows, today, onEdit } = props
  const { hash } = useLocation()
  const section = useRef<HTMLElement>(null)
  const shown = rows.length > 0
  // Home sends here for a late order: this list is under everything there is to ask for.
  useEffect(() => {
    if (shown && hash === '#coming') section.current?.scrollIntoView()
  }, [shown, hash])
  if (!shown) return null
  return (
    <section ref={section} className={styles.group} aria-labelledby="coming-title">
      <h2 id="coming-title" className={styles.h2}>
        في الطريق <b>{rows.length}</b>
      </h2>
      <p className={styles.explain}>لما تعتمد استلام الصنف، اللي وصل بيتخصم من هنا لوحده.</p>
      <ul className={styles.plain} aria-label="في الطريق">
        {rows.map((r) => (
          <li key={r.itemCode} className={styles.card}>
            <span className={styles.cardText}>
              <b>
                <ItemName item={r.item} />
              </b>
              <small>
                <Bdi>{r.itemCode}</Bdi> · الطلب {r.ordered} بتاريخ {formatDay(r.orderedOn)} (
                {daysAgo(daysBetween(r.orderedOn, today))})
                {r.arrived > 0 ? ` · وصل ${r.arrived}` : ''}
              </small>
            </span>
            <span className={styles.ask}>
              <small>لسه جاي</small>
              <strong>{r.left}</strong>
            </span>
            <span className={styles.actions}>
              <Button aria-label={`عدّل طلب ${r.item.nameAr}`} onClick={() => onEdit(r)}>
                عدّل
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Another company's last price under the one in use. On the screen only: the paper can go to the
 * company, and what others ask is not for its eyes.
 */
function Cheaper(props: {
  readonly prices: readonly CompanyPrice[] | undefined
  readonly item: Item
}) {
  const { prices = [], item } = props
  const best = prices.find((p) => p.key !== supplierKey(item.supplier))
  if (!best || prices.length < 2 || best.priceMinor >= item.priceMinor) return null
  return (
    <small className={styles.hint}>
      أرخص عند {best.name}: <Bdi>{formatMoney(best.priceMinor)}</Bdi> ج يوم {formatDay(best.day)}
    </small>
  )
}

const SORTS: SortColumns<PlannedRow> = {
  name: (r) => r.item.nameAr,
  company: (r) => r.item.supplier.trim(),
  balance: (r) => r.balance,
  reorder: (r) => r.reorder,
  monthly: (r) => r.monthly,
  needed: (r) => r.needed,
  suggested: (r) => r.suggested,
  price: (r) => r.item.priceMinor,
  value: (r) => r.valueMinor,
}

const { needed: _needed, ...PLAIN_SORTS } = SORTS

/** كشف الطلبات: what is out or low, and how much to ask for. */
export default function Reorder() {
  const { movements } = useData()
  const { rows: stock, months } = useLedger()
  const [params, setParams] = useSearchParams()
  const asked = Number(params.get('cover'))
  const cover = COVERS.includes(asked) ? asked : DEFAULT_COVER
  const { orders, loaded, denied } = useOrders()
  const { denied: noPast } = usePastOrders()
  const prices = useMemo(() => companyPrices(movements), [movements])
  const usualDays = useCompanyDays()
  const [ordering, setOrdering] = useState(false)
  /** The budget as it was typed, and what the orders recorded since took off it, by item. */
  const [charged, setCharged] = useState<{
    readonly from: number
    readonly paid: ReadonlyMap<string, Paid>
  } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [budgetText, setBudgetText] = useState(params.get('budget') ?? '')
  const budget = readBudget(budgetText)
  const today = useCairoToday()
  const byCode = useMemo(() => new Map(stock.map((r) => [r.item.code, r.item])), [stock])
  const allComing = useMemo(
    () =>
      onTheWay(orders, movements).flatMap((o): Coming[] => {
        const item = byCode.get(o.itemCode)
        return item ? [{ ...o, item }] : []
      }),
    [orders, movements, byCode],
  )
  const allRows = useMemo(
    () =>
      reorderList(
        stock,
        movements,
        months,
        cover,
        new Map(allComing.map((o) => [o.itemCode, o.left])),
      ),
    [stock, movements, months, cover, allComing],
  )
  // The chosen company stays chosen when its last item leaves the list: falling back to all of them
  // would put the others' items, and the budget, on a paper meant for it.
  const company = params.get('company')?.trim() ?? ''
  const companies = [
    ...new Set([company, ...[...allRows, ...allComing].map((r) => r.item.supplier.trim())]),
  ]
    .filter((c) => c !== '')
    .sort((a, b) => a.localeCompare(b, 'ar'))
  const unnamed = [...allRows, ...allComing].some((r) => r.item.supplier.trim() === '')
  const ofCompany = (r: { readonly item: Item }): boolean =>
    company === '' || r.item.supplier.trim() === company
  // One budget for the store: choosing a company shows its part, to send it its order.
  const plan = useMemo(
    () => (typeof budget === 'number' ? planBudget(allRows, budget) : null),
    [allRows, budget],
  )
  const planned = useMemo(
    () => plan?.buy ?? allRows.map((r): PlannedRow => ({ ...r, needed: r.suggested })),
    [plan, allRows],
  )
  const rows = planned.filter(ofCompany)
  const left = plan?.left.filter(ofCompany) ?? []
  const unpriced = plan?.unpriced.filter(ofCompany) ?? []
  // A paper of one company can go to it: what the store has to spend is not for its eyes.
  const budgetOnPaper = plan !== null && company === ''
  const { sorted, head } = useSort(budgetOnPaper ? SORTS : PLAIN_SORTS)
  const coming = allComing.filter(ofCompany)
  const choose = (name: string, value: string): void =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value === '') next.delete(name)
        else next.set(name, value)
        return next
      },
      { replace: true },
    )
  const showBudget = (text: string): void => {
    setBudgetText(text)
    choose('budget', readBudget(text) === 'bad' ? '' : text.trim())
  }
  const typeBudget = (text: string): void => {
    showBudget(text)
    setCharged(null)
  }
  // What was ordered is paid for: the same money is not planned twice. What is taken back of an
  // order recorded over this budget goes back to it; an older order was not paid from it.
  const charge = (pieces: readonly Asked[]): void => {
    if (typeof budget !== 'number') return
    const { from, paid } = charged ?? { from: budget, paid: new Map<string, Paid>() }
    const next = new Map(paid)
    for (const { itemCode, qty } of pieces) {
      const before = next.get(itemCode) ?? { qty: 0, cost: 0 }
      if (qty >= 0) {
        const price = byCode.get(itemCode)?.priceMinor ?? 0
        next.set(itemCode, { qty: before.qty + qty, cost: before.cost + qty * price })
      } else if (before.qty > 0) {
        // Given back at what was taken for it, whatever the item costs by now.
        const kept = Math.max(0, before.qty + qty)
        next.set(itemCode, { qty: kept, cost: Math.round((before.cost * kept) / before.qty) })
      }
    }
    const total = [...next.values()].reduce((n, p) => n + p.cost, 0)
    setCharged({ from, paid: next })
    showBudget(formatPriceInput(Math.max(0, from - total)))
  }
  // Not awaited: offline it waits on the device, and a refusal shows in the sync pill.
  const save = (next: readonly StillToCome[]): void => {
    // What came whole and is asked for again is kept, for how long the company took.
    const past = noPast ? [] : replacedOrders(next, orders, movements, today)
    saveOrders(
      next.map((o) => orderFor(o, orders, movements)),
      past,
    ).catch(() => undefined)
    setOrdering(false)
    setEditing(null)
  }
  // An item keeps one order. What is still to come of the last one goes on in it, from its day.
  const saveAsked = (asked: readonly Asked[], day: string): void => {
    charge(asked)
    save(
      asked.map(({ itemCode, qty }) => {
        const before = allComing.find((o) => o.itemCode === itemCode)
        return {
          itemCode,
          left: qty + (before?.left ?? 0),
          orderedOn: before && before.orderedOn < day ? before.orderedOn : day,
        }
      }),
    )
  }
  const edited = allComing.find((o) => o.itemCode === editing)
  const drop = (code: string, gaveUp: boolean): void => {
    const order = orders.find((o) => o.itemCode === code)
    const past = order && gaveUp && !noPast ? putAway(order, today, true) : undefined
    deleteOrder(code, past).catch(() => undefined)
    if (edited) charge([{ itemCode: code, qty: -edited.left }])
    setEditing(null)
  }
  const saveEdited = (o: StillToCome): void => {
    const more = o.left - (edited?.left ?? o.left)
    if (more !== 0) charge([{ itemCode: o.itemCode, qty: more }])
    save([o])
  }
  const paidMinor = [...(charged?.paid.values() ?? [])].reduce((n, p) => n + p.cost, 0)
  const pieces = rows.reduce((n, r) => n + r.suggested, 0)
  const value = rows.reduce((n, r) => n + r.valueMinor, 0)

  // Only the store's own paper lists what the money does not reach.
  const nothing =
    rows.length === 0 &&
    coming.length === 0 &&
    !(budgetOnPaper && left.length + unpriced.length > 0)
  // Quantities cut to a budget do not last that long, and a company is not told why.
  const covers = !plan
    ? ` · تغطية ${coverLabel(cover)}`
    : company === ''
      ? ` · المحتاج محسوب على ${coverLabel(cover)}`
      : ''

  return (
    <ReportShell
      title="كشف الطلبات"
      subtitle={`الأصناف المحتاجة طلب، من غير اللي جاي يكفيه${covers}${company === '' ? '' : ` · ${company}`}`}
      signatures={['أمين المخزن', 'المراجع']}
      empty={nothing}
      onDownload={
        (!loaded && !denied) || nothing
          ? undefined
          : () =>
              downloadReorder({
                rows,
                coming,
                cover: plan && !budgetOnPaper ? '' : coverLabel(cover),
                ...(budgetOnPaper ? { plan } : {}),
              })
      }
      controls={
        <>
          <label className={styles.field}>
            <span>الكمية تكفي</span>
            <select value={cover} onChange={(e) => choose('cover', e.target.value)}>
              {COVERS.map((n) => (
                <option key={n} value={n}>
                  {coverLabel(n)}
                </option>
              ))}
            </select>
          </label>
          {companies.length > 1 || (companies.length === 1 && unnamed) ? (
            <label className={styles.field}>
              <span>الشركة</span>
              <select value={company} onChange={(e) => choose('company', e.target.value)}>
                <option value="">كل الشركات</option>
                {companies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <BudgetField text={budgetText} onChange={typeBudget} />
          {loaded && rows.length > 0 ? (
            <Button onClick={() => setOrdering(true)}>سجّل اللي اتطلب</Button>
          ) : null}
        </>
      }
    >
      {denied ? (
        <p className={styles.notice}>تسجيل اللي اتطلب هيشتغل بعد نشر آخر نسخة من البرنامج.</p>
      ) : loaded ? null : (
        <p className={`${styles.notice} ${styles.keep}`}>
          الطلبات اللي في الطريق لسه ما اتحمّلتش، فممكن يكون فيه أصناف هنا اتطلبت قبل كده.
        </p>
      )}
      {denied || loaded ? null : (
        <p className={styles.notice}>وصّل النت عشان تقدر تسجّل اللي اتطلب.</p>
      )}
      {budget === 'bad' ? (
        <p id="budget-wrong" className={`${styles.error} ${styles.screenOnly}`} role="status">
          اكتب الميزانية رقم بس، زي 200000. الكشف دلوقتي من غير ميزانية.
        </p>
      ) : null}
      {paidMinor > 0 && plan ? (
        <p className={styles.notice} role="status">
          اللي اتسجّل قيمته <Bdi>{formatMoney(paidMinor)}</Bdi> ج واتخصم من الميزانية.
        </p>
      ) : null}
      {plan ? <BudgetTotals plan={plan} company={company} companyMinor={value} /> : null}
      {rows.length === 0 ? (
        <p className={`${styles.empty} ${plan && company !== '' ? styles.screenOnly : ''}`}>
          {left.length + unpriced.length > 0
            ? 'الميزانية دي مفيهاش ولا قطعة من الأصناف دي.'
            : 'مفيش أصناف محتاجة طلب دلوقتي.'}
        </p>
      ) : (
        <>
          <HowCounted>
            الكمية المقترحة = متوسط المطلوب في الشهر × المدة، ناقص الرصيد واللي في الطريق. الصنف
            اللي اتصرف بداله بديل محسوب عليه هو، مش على البديل.
            {plan
              ? ' الميزانية بتتوزع قطعة قطعة: كل قطعة للصنف اللي هيحتاجها الأول حسب رصيده واستهلاكه، واللي تحت الصفر قبل الكل. لو اتنين زي بعض، اللي بيتطلب أكتر وبعده الأرخص. الصنف اللي سعر القطعة منه أكبر من الباقي بنعدّيه للي بعده.'
              : ''}
          </HowCounted>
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
                      {r.onTheWay > 0 ? ` · في الطريق ${r.onTheWay}` : ''}
                    </small>
                    <Cheaper prices={prices.get(r.item.code)} item={r.item} />
                  </span>
                  <span className={styles.ask}>
                    <small>اطلب</small>
                    <strong>{r.suggested}</strong>
                    {r.needed > r.suggested ? <small>من {r.needed}</small> : null}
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
                <SortTh className={styles.nameCol} {...head('name')}>
                  الصنف
                </SortTh>
                <th scope="col">المقاس</th>
                <SortTh {...head('company')}>الشركة</SortTh>
                <SortTh {...head('balance')} numbers>
                  الرصيد
                </SortTh>
                <SortTh {...head('reorder')} numbers>
                  حد الطلب
                </SortTh>
                <SortTh {...head('monthly')} numbers>
                  المطلوب في الشهر
                </SortTh>
                <th scope="col">في الطريق</th>
                {budgetOnPaper ? (
                  <SortTh {...head('needed')} numbers>
                    المحتاج
                  </SortTh>
                ) : null}
                <SortTh {...head('suggested')} numbers>
                  {budgetOnPaper ? 'نشتري' : 'الكمية المقترحة'}
                </SortTh>
                <SortTh className={styles.money} {...head('price')} numbers>
                  السعر
                </SortTh>
                <SortTh className={styles.money} {...head('value')} numbers>
                  القيمة
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {sorted(rows).map((r, i) => (
                <tr key={r.item.code}>
                  <td>{i + 1}</td>
                  <td>{r.item.page}</td>
                  <td>
                    <Bdi>{r.item.code}</Bdi>
                  </td>
                  <td className={styles.nameCol}>
                    <Link to={`/items/${r.item.code}`}>{r.item.nameAr}</Link>
                    <Cheaper prices={prices.get(r.item.code)} item={r.item} />
                  </td>
                  <td>
                    <SizeText size={r.item.size} />
                  </td>
                  <td>{r.item.supplier}</td>
                  <td>
                    <Bdi>{r.balance}</Bdi>
                  </td>
                  <td>{r.reorder}</td>
                  <td>{r.monthly}</td>
                  <td>{r.onTheWay === 0 ? '' : r.onTheWay}</td>
                  {budgetOnPaper ? <td>{r.needed}</td> : null}
                  <td className={styles.strong}>{r.suggested}</td>
                  <td className={styles.money}>
                    <Bdi>{formatMoney(r.item.priceMinor)}</Bdi>
                  </td>
                  <td className={styles.money}>
                    <Bdi>{formatMoney(r.valueMinor)}</Bdi>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={budgetOnPaper ? 11 : 10}>
                  الإجمالي
                </th>
                <td>{pieces}</td>
                <td />
                <td className={styles.money}>
                  <Bdi>{formatMoney(value)}</Bdi>
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
      <LeftOut left={left} unpriced={unpriced} screenOnly={company !== ''} />
      <OnTheWayList rows={coming} today={today} onEdit={(r) => setEditing(r.itemCode)} />
      {ordering ? (
        <OrderSheet
          rows={rows}
          today={today}
          prices={prices}
          usualDays={usualDays}
          onSave={saveAsked}
          onClose={() => setOrdering(false)}
        />
      ) : null}
      {edited ? (
        <EditOrder
          // A receipt that comes meanwhile changes what is left: ask again with the new number.
          key={`${edited.itemCode} ${edited.left}`}
          order={edited}
          today={today}
          onSave={saveEdited}
          onDrop={drop}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </ReportShell>
  )
}
