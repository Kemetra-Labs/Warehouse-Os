import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { addSettlement, removeSettlement } from '../../../data/repos/settlements'
import { useSettlements } from '../../../data/SettlementsProvider'
import { countOf } from '../../../domain/arabicCount'
import { cairoToday } from '../../../domain/dates'
import type { ReceiptRow } from '../../../domain/entry'
import { formatDay } from '../../../domain/fieldInput'
import {
  arrivalsFor,
  followShortages,
  MAX_SETTLEMENT_REF,
  settlementProblems,
  type AppliedSettlement,
  type Settlement,
  type SettlementKind,
  type Shortage,
} from '../../../domain/missing'
import { formatMoney } from '../../../domain/money'
import { namesByUse } from '../../../domain/recentNames'
import { NO_SUPPLIER, supplierKey } from '../../../domain/supplierStatement'
import type { Item } from '../../../domain/types'
import { parseQtyInput } from '../../../domain/fieldInput'
import { Bdi } from '../../components/Bdi'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import styles from './Missing.module.css'
import { ReportShell } from './ReportShell'
import report from './Reports.module.css'

const KINDS: readonly { readonly kind: SettlementKind; readonly label: string }[] = [
  { kind: 'came', label: 'الشركة كمّلته' },
  { kind: 'credit', label: 'اتخصم بإشعار' },
  { kind: 'dropped', label: 'اتشال من المطالبة' },
]

/** How long a piece has been owed, the way it is said. */
function since(day: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000)
  return days <= 0 ? 'النهارده' : `من ${countOf(days, 'day')}`
}

const papersOf = (s: { readonly deliveryNo: string; readonly invoiceNo: string }): string =>
  `إذن ${s.deliveryNo || '—'} · فاتورة ${s.invoiceNo || '—'}`

export interface CloseFormProps {
  readonly shortage: Shortage
  readonly receipts: readonly ReceiptRow[]
  readonly settlements: readonly Settlement[]
  readonly today: string
  readonly onSave: (settlement: Settlement) => void
}

/** How some or all of one shortage was closed. */
export function CloseForm({ shortage, receipts, settlements, today, onSave }: CloseFormProps) {
  const arrivals = useMemo(
    () => arrivalsFor(shortage, receipts, settlements),
    [shortage, receipts, settlements],
  )
  const [kind, setKind] = useState<SettlementKind>('came')
  const [from, setFrom] = useState('')
  const [note, setNote] = useState('')
  const [qtyText, setQtyText] = useState<string | null>(null)
  const [day, setDay] = useState(today)
  const [tried, setTried] = useState(false)
  const arrival = arrivals.find((a) => a.receiptId === from)
  const most =
    kind === 'came' ? Math.min(shortage.remaining, arrival?.free ?? 0) : shortage.remaining
  const qty = qtyText === null ? most || shortage.remaining : (parseQtyInput(qtyText) ?? 0)
  const settlement: Omit<Settlement, 'id'> = {
    receiptId: shortage.receiptId,
    itemCode: shortage.itemCode,
    supplier: shortage.supplier,
    deliveryNo: shortage.deliveryNo,
    kind,
    qty,
    // Pieces that came are dated as their receipt.
    day: kind === 'came' ? (arrival?.day ?? today) : day,
    ref: kind === 'came' ? from : note.trim(),
  }
  const problems = settlementProblems({ ...settlement, id: 'new' }, { today, most: most || qty })

  const save = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    setTried(true)
    if (problems.length > 0) return
    onSave({ ...settlement, id: crypto.randomUUID() })
  }

  return (
    <form className={styles.form} onSubmit={save}>
      <div className={styles.kinds} role="group" aria-label="اتقفل إزاي">
        {KINDS.map((k) => (
          <Button
            key={k.kind}
            variant={kind === k.kind ? 'primary' : 'secondary'}
            aria-pressed={kind === k.kind}
            onClick={() => {
              setKind(k.kind)
              setNote('')
              setTried(false)
            }}
          >
            {k.label}
          </Button>
        ))}
      </div>
      {kind === 'came' ? (
        arrivals.length === 0 ? (
          <p className={styles.note}>
            مفيش استلام بعده من الشركة فيه الصنف ده. استلم القطع الأول من «استلام طلبية»، وبعدين
            اقفلها من هنا.
          </p>
        ) : (
          <fieldset className={styles.arrivals}>
            <legend>جت في أنهي إذن؟</legend>
            {arrivals.map((a) => (
              <label key={a.receiptId}>
                <input
                  type="radio"
                  name="arrival"
                  checked={from === a.receiptId}
                  onChange={() => {
                    setFrom(a.receiptId)
                    setQtyText(null)
                  }}
                />
                <span>
                  إذن {a.deliveryNo || '—'} · {formatDay(a.day)} · فيه {countOf(a.free, 'piece')}
                </span>
              </label>
            ))}
          </fieldset>
        )
      ) : (
        <>
          <label className={styles.field}>
            <span>{kind === 'credit' ? 'رقم إشعار الخصم' : 'السبب'}</span>
            <input
              type="text"
              dir="auto"
              autoComplete="off"
              maxLength={MAX_SETTLEMENT_REF}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span>التاريخ</span>
            <input type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
        </>
      )}
      <label className={styles.field}>
        <span>كام قطعة (الباقي {shortage.remaining})</span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={qtyText ?? String(qty)}
          onChange={(e) => setQtyText(e.target.value)}
        />
      </label>
      {tried && problems.length > 0 ? (
        <p className={styles.error} role="alert">
          {problems.join(' ')}
        </p>
      ) : null}
      <Button type="submit" variant="primary">
        سجّل
      </Button>
    </form>
  )
}

function Written({
  of,
  receipts,
  onRemove,
}: {
  readonly of: AppliedSettlement
  readonly receipts: readonly ReceiptRow[]
  readonly onRemove: (id: string) => void
}) {
  const [asked, setAsked] = useState(false)
  const from = receipts.find((r) => r.id === of.ref)
  const how: ReactNode =
    of.kind === 'came' ? (
      <Link to={`/receive/${of.ref}`}>جت في إذن {from?.deliveryNo.trim() || '—'}</Link>
    ) : of.kind === 'credit' ? (
      <>إشعار خصم {of.ref}</>
    ) : (
      <>اتشال: {of.ref}</>
    )
  return (
    <li className={styles.written}>
      <span>
        {countOf(of.qty, 'piece')} · {how} · {formatDay(of.day)}
        {of.void ? <b className={styles.error}> · الإذن ده اتلغى، فمش محسوبة</b> : null}
      </span>
      <Button
        variant={asked ? 'danger' : 'secondary'}
        onClick={() => (asked ? onRemove(of.id) : setAsked(true))}
      >
        {asked ? 'أكّد المسح' : 'امسح'}
      </Button>
    </li>
  )
}

interface CardsProps {
  readonly label: string
  readonly rows: readonly Shortage[]
  readonly receipts: readonly ReceiptRow[]
  readonly itemsByCode: ReadonlyMap<string, Item>
  readonly today: string
  /** Undefined while nothing can be written down. */
  readonly onClose?: (shortage: Shortage) => void
  readonly onRemove: (id: string) => void
}

function Cards(props: CardsProps) {
  const { label, rows, receipts, itemsByCode, today, onClose, onRemove } = props
  return (
    <ul className={styles.list} aria-label={label}>
      {rows.map((s) => {
        const item = itemsByCode.get(s.itemCode)
        return (
          <li key={s.key} className={styles.card}>
            <b>
              <Link to={`/items/${s.itemCode}`}>{item?.nameAr ?? s.itemCode}</Link>
              {item && item.size !== '' ? (
                <>
                  {' '}
                  · <Bdi>{item.size}</Bdi>
                </>
              ) : null}
            </b>
            <small>
              <Link to={`/receive/${s.receiptId}`}>{papersOf(s)}</Link> · {formatDay(s.day)}
              {s.remaining > 0 ? ` · ${since(s.day, today)}` : ''}
            </small>
            <small>
              {s.remaining > 0 ? (
                <>
                  الباقي {s.remaining} من {s.short} · قيمته{' '}
                  <Bdi>{formatMoney(s.remainingMinor)}</Bdi> ج
                </>
              ) : (
                <>اتقفل: {countOf(s.short, 'piece')}</>
              )}
              {s.settled > s.short ? ` · متسجّل زيادة ${s.settled - s.short}، راجعها` : ''}
            </small>
            {s.settlements.length > 0 ? (
              <ul className={styles.history}>
                {s.settlements.map((w) => (
                  <Written key={w.id} of={w} receipts={receipts} onRemove={onRemove} />
                ))}
              </ul>
            ) : null}
            {s.remaining > 0 && onClose ? (
              <Button onClick={() => onClose(s)}>اقفل الناقص ده</Button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** The claim as it prints: what is still owed, line by line. */
function Claim(props: {
  readonly rows: readonly Shortage[]
  readonly itemsByCode: ReadonlyMap<string, Item>
  readonly company: boolean
}) {
  const { rows, itemsByCode, company } = props
  return (
    <table className={`${report.table} ${styles.paper}`} aria-label="الناقص المطلوب">
      <thead>
        <tr>
          <th scope="col">م</th>
          {company ? null : <th scope="col">الشركة</th>}
          <th scope="col">الكود</th>
          <th scope="col" className={report.nameCol}>
            الصنف
          </th>
          <th scope="col">الإذن والفاتورة</th>
          <th scope="col">التاريخ</th>
          <th scope="col">الناقص</th>
          <th scope="col">الباقي</th>
          <th scope="col">قيمة الباقي (ج)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s, i) => (
          <tr key={s.key}>
            <td>{i + 1}</td>
            {company ? null : <td>{s.supplier || NO_SUPPLIER}</td>}
            <td>
              <Bdi>{s.itemCode}</Bdi>
            </td>
            <td className={report.nameCol}>{itemsByCode.get(s.itemCode)?.nameAr ?? s.itemCode}</td>
            <td>{papersOf(s)}</td>
            <td>{formatDay(s.day)}</td>
            <td>{s.short}</td>
            <td className={report.strong}>{s.remaining}</td>
            <td className={report.strong}>{formatMoney(s.remainingMinor)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={company ? 6 : 7}>
            الإجمالي
          </th>
          <td>{rows.reduce((n, s) => n + s.remaining, 0)}</td>
          <td>{formatMoney(rows.reduce((n, s) => n + s.remainingMinor, 0))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/** متابعة الناقص: what the companies still owe, until each piece is closed. */
export default function Missing() {
  const { receipts, items } = useData()
  const { settlements, loaded, denied } = useSettlements()
  const [params, setParams] = useSearchParams()
  const [closing, setClosing] = useState<string | null>(null)
  const today = cairoToday()
  const name = params.get('name') ?? ''
  const itemsByCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items])
  const shortages = useMemo(() => followShortages(receipts, settlements), [receipts, settlements])
  const companies = useMemo(() => {
    const written = new Map<string, string[]>()
    for (const s of shortages) {
      written.set(s.companyKey, [...(written.get(s.companyKey) ?? []), s.supplier || NO_SUPPLIER])
    }
    return [...written]
      .map(([key, names]) => ({ key, name: namesByUse(names)[0] ?? NO_SUPPLIER }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
  }, [shortages])
  const key = name === '' ? null : supplierKey(name)
  const shown = key === null ? shortages : shortages.filter((s) => s.companyKey === key)
  const open = shown.filter((s) => s.remaining > 0)
  const closed = shown.filter((s) => s.remaining === 0).reverse()
  const shownName = companies.find((c) => c.key === key)?.name ?? name
  const target = open.find((s) => s.key === closing)
  const ready = loaded && !denied
  const value = open.reduce((n, s) => n + s.remainingMinor, 0)
  const pieces = open.reduce((n, s) => n + s.remaining, 0)
  // Offline the write waits; a refusal shows in the sync pill.
  const remove = (id: string): void => void removeSettlement(id).catch(() => undefined)
  const cards = { receipts, itemsByCode, today, onRemove: remove }

  return (
    <ReportShell
      title="متابعة الناقص"
      subtitle={`${key === null ? 'كل الشركات' : shownName} · لحد ${formatDay(today)}`}
      signatures={
        key === null ? ['أمين المخزن', 'المراجع'] : ['أمين المخزن', 'مندوب الشركة', 'المراجع']
      }
      empty={shortages.length === 0}
      controls={
        <label className={report.field}>
          <span>الشركة</span>
          <select
            value={shownName}
            onChange={(e) => setParams(e.target.value === '' ? {} : { name: e.target.value })}
          >
            <option value="">كل الشركات</option>
            {key !== null && !companies.some((c) => c.key === key) ? (
              <option value={name}>{name}</option>
            ) : null}
            {companies.map((c) => (
              <option key={c.key} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {denied ? (
        <p className={report.notice}>
          عشان تقفل الناقص لازم نشر النسخة الجديدة من البرنامج على السيرفر الأول.
        </p>
      ) : null}
      {!loaded && !denied ? <p className={report.explain}>بنجيب اللي اتقفل قبل كده...</p> : null}
      {open.length === 0 ? (
        <p className={report.empty}>مفيش ناقص مستني{key === null ? '' : ` من ${shownName}`}.</p>
      ) : (
        <>
          <p className={`${report.explain} ${report.keep}`}>
            لسه ناقص {countOf(pieces, 'piece')}، قيمتها <Bdi>{formatMoney(value)}</Bdi> ج بسعر
            الفاتورة.
          </p>
          <Cards
            label="ناقص مستني"
            rows={open}
            {...cards}
            onClose={ready ? (s) => setClosing(s.key) : undefined}
          />
          <Claim rows={open} itemsByCode={itemsByCode} company={key !== null} />
        </>
      )}
      {closed.length > 0 ? (
        <details className={styles.closed}>
          <summary>اتقفل ({closed.length})</summary>
          <Cards label="ناقص اتقفل" rows={closed} {...cards} />
        </details>
      ) : null}
      <BottomSheet open={target !== undefined} title="اقفل الناقص" onClose={() => setClosing(null)}>
        {target ? (
          <CloseForm
            key={target.key}
            shortage={target}
            receipts={receipts}
            settlements={settlements}
            today={today}
            onSave={(s) => {
              setClosing(null)
              void addSettlement(s).catch(() => undefined)
            }}
          />
        ) : null}
      </BottomSheet>
    </ReportShell>
  )
}
