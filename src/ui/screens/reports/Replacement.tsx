import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { HOSPITAL_NAME, STORE_NAME } from '../../../app/nav'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import { countOf } from '../../../domain/arabicCount'
import { formatExpiry } from '../../../domain/fieldInput'
import { itemLabel, ltr } from '../../../domain/itemLabel'
import { replacementMessage } from '../../../domain/orderMessage'
import {
  askedQty,
  replacementGroups,
  requestProblem,
  type AskedLine,
  type ReplacementGroup,
  type ReplacementLine,
} from '../../../domain/replacement'
import { EXPIRY_LATER_DAYS, EXPIRY_SOON_DAYS, expiryAlerts } from '../../../domain/reports'
import { NO_SUPPLIER, supplierKey } from '../../../domain/supplierStatement'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { SizeText } from '../../components/SizeText'
import { replaceOnType } from '../../components/replaceOnType'
import { useCairoToday } from '../../useCairoToday'
import sheet from './OrderSheets.module.css'
import own from './Replacement.module.css'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'
import { SendRequest } from './SendRequest'

const BACK = { to: '/reports/expiry', label: 'الصلاحيات' }
const HORIZONS = [EXPIRY_SOON_DAYS, EXPIRY_LATER_DAYS]
const NO_NAME = supplierKey(NO_SUPPLIER)

/** What was changed by hand of a line; the rest follows the stock. */
interface Change {
  readonly on?: boolean
  readonly text?: string
}

function Companies(props: {
  readonly groups: readonly ReplacementGroup[]
  readonly linkTo: (name: string) => string
}) {
  return (
    <ul className={styles.plain} aria-label="الشركات">
      {props.groups.map((g) => (
        <li key={g.key}>
          <Link to={props.linkTo(g.name)} className={styles.card}>
            <span className={styles.cardText}>
              <b>{g.name}</b>
              <small>أقرب صلاحية {formatExpiry(g.lines[0]?.expiry ?? null)}</small>
            </span>
            <span className={styles.ask}>
              <small>تشغيلات</small>
              <strong>{g.lines.length}</strong>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function EditLine(props: {
  readonly line: ReplacementLine
  readonly on: boolean
  readonly text: string
  readonly onChange: (change: Change) => void
}) {
  const { line, on, text, onChange } = props
  const { batchNo } = line
  return (
    <li>
      <label className={sheet.pick}>
        <input type="checkbox" checked={on} onChange={(e) => onChange({ on: e.target.checked })} />
        <span className={own.text}>
          <ItemName item={line.item} />
          <small>
            <Bdi>{line.itemCode}</Bdi>
            {batchNo === null ? null : (
              <>
                {' '}
                · تشغيلة <Bdi>{batchNo}</Bdi>
              </>
            )}
          </small>
          <small className={line.level === 'expired' ? own.expired : undefined}>
            {line.level === 'expired' ? 'انتهت' : 'تنتهي'} <Bdi>{formatExpiry(line.expiry)}</Bdi> ·
            بالكتير {line.atMost}
          </small>
        </span>
      </label>
      {on ? (
        <input
          className={sheet.qty}
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          aria-label={`كمية ${itemLabel(line.item)}${batchNo === null ? '' : ` تشغيلة ${batchNo}`}`}
          aria-invalid={askedQty({ line, text }) === null}
          value={text}
          onFocus={replaceOnType}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      ) : null}
    </li>
  )
}

/** What the company is given: only what was ticked. A wrong quantity is left blank, never printed. */
function RequestPaper(props: { readonly company: string; readonly asked: readonly AskedLine[] }) {
  const { company, asked } = props
  return (
    <div className={own.paper}>
      <p>السادة / {company === '' ? '........................' : company}</p>
      <p>برجاء استبدال التشغيلات الآتية بتشغيلات صلاحيتها أطول:</p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">م</th>
            <th scope="col">الكود</th>
            <th scope="col" className={styles.nameCol}>
              الصنف
            </th>
            <th scope="col">المقاس</th>
            <th scope="col">التشغيلة</th>
            <th scope="col">الصلاحية</th>
            <th scope="col">إذن التسليم</th>
            <th scope="col">الكمية</th>
          </tr>
        </thead>
        <tbody>
          {asked.map(({ line, text }, i) => (
            <tr key={line.key}>
              <td>{i + 1}</td>
              <td className={styles.whole}>
                <Bdi>{line.itemCode}</Bdi>
              </td>
              <td className={styles.nameCol}>{line.item.nameAr}</td>
              <td>
                <SizeText size={line.item.size} />
              </td>
              <td className={styles.breaks}>
                <Bdi>{line.batchNo ?? '—'}</Bdi>
              </td>
              <td className={styles.whole}>
                <Bdi>{formatExpiry(line.expiry)}</Bdi>
              </td>
              <td className={styles.breaks}>{line.deliveries.map(ltr).join('، ') || '—'}</td>
              <td className={styles.strong}>{askedQty({ line, text })}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={7}>
              عدد القطع
            </th>
            <td>{asked.reduce((n, a) => n + (askedQty(a) ?? 0), 0)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** طلب استبدال: one company's batches near their expiry, to print or to send it. */
export default function Replacement() {
  const { movements } = useData()
  const { rows } = useLedger()
  const today = useCairoToday()
  const [params, setParams] = useSearchParams()
  const [changes, setChanges] = useState<ReadonlyMap<string, Change>>(new Map())
  const wantedDays = Number(params.get('days'))
  const days = HORIZONS.includes(wantedDays) ? wantedDays : EXPIRY_SOON_DAYS
  const alerts = useMemo(() => expiryAlerts(rows, movements, today), [rows, movements, today])
  const groups = useMemo(
    () =>
      replacementGroups(
        days === EXPIRY_LATER_DAYS ? alerts : alerts.filter((a) => a.level !== 'later'),
        movements,
      ),
    [alerts, movements, days],
  )
  const wanted = params.get('company') ?? ''
  const chosen =
    wanted === ''
      ? groups.length === 1
        ? groups[0]
        : undefined
      : groups.find((g) => g.key === supplierKey(wanted))
  const company = chosen === undefined || chosen.key === NO_NAME ? '' : chosen.name

  const lines = (chosen?.lines ?? []).map((line) => {
    const change = changes.get(line.key)
    return {
      line,
      on: change?.on ?? line.suggested > 0,
      text: change?.text ?? (line.suggested > 0 ? String(line.suggested) : ''),
    }
  })
  const asked = lines.filter((l) => l.on)
  const problem = requestProblem(asked)
  const ready = problem === null
  const patch = (key: string, change: Change): void =>
    setChanges((prev) => new Map(prev).set(key, { ...prev.get(key), ...change }))
  const withParam = (name: string, value: string): URLSearchParams => {
    const next = new URLSearchParams(params)
    if (value === '') next.delete(name)
    else next.set(name, value)
    return next
  }
  const choose = (name: string, value: string): void => {
    const next = withParam(name, value)
    // The only company of one period stays chosen when another period brings more of them.
    if (name === 'days' && chosen !== undefined) next.set('company', chosen.name)
    setParams(next, { replace: true })
  }
  const message = (): string =>
    replacementMessage({
      from: `${STORE_NAME} - ${HOSPITAL_NAME}`,
      day: today,
      lines: asked.map((a) => ({
        nameAr: a.line.item.nameAr,
        size: a.line.item.size,
        code: a.line.itemCode,
        batchNo: a.line.batchNo,
        expiry: a.line.expiry,
        qty: askedQty(a) ?? 0,
      })),
    })

  return (
    <ReportShell
      title="طلب استبدال"
      subtitle="تشغيلات قربت تنتهي أو انتهت"
      back={BACK}
      signatures={['أمين المخزن', 'مندوب الشركة']}
      empty={!ready}
      portrait
      controls={
        <>
          {groups.length > 0 || wanted !== '' ? (
            <label className={styles.field}>
              <span>الشركة</span>
              <select
                value={chosen?.name ?? wanted}
                onChange={(e) => choose('company', e.target.value)}
              >
                <option value="">اختار الشركة</option>
                {chosen === undefined && wanted !== '' ? (
                  <option value={wanted}>{wanted}</option>
                ) : null}
                {groups.map((g) => (
                  <option key={g.key} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={styles.field}>
            <span>هتنتهي خلال</span>
            <select value={days} onChange={(e) => choose('days', e.target.value)}>
              {HORIZONS.map((n) => (
                <option key={n} value={n}>
                  {n} يوم
                </option>
              ))}
            </select>
          </label>
        </>
      }
    >
      {chosen === undefined ? (
        groups.length === 0 || wanted !== '' ? (
          <p className={styles.empty}>
            مفيش تشغيلات منتهية أو هتنتهي خلال {days} يوم{wanted === '' ? '' : ` من ${wanted}`}.
          </p>
        ) : (
          <Companies groups={groups} linkTo={(name) => `?${withParam('company', name)}`} />
        )
      ) : (
        <>
          <div className={own.editor}>
            <p className={sheet.note}>
              الصرف مش بيسجّل التشغيلة، فالكمية دي أقصى حاجة ممكن تكون موجودة. عدّ اللي على الرف
              وعدّلها، وشيل العلامة من اللي مش عايز تستبدله.
            </p>
            <ul className={sheet.lines} aria-label="التشغيلات المطلوب استبدالها">
              {lines.map(({ line, on, text }) => (
                <EditLine
                  key={line.key}
                  line={line}
                  on={on}
                  text={text}
                  onChange={(change) => patch(line.key, change)}
                />
              ))}
            </ul>
            {ready ? (
              <p className={sheet.note}>
                في الطلب{' '}
                {countOf(
                  asked.reduce((n, a) => n + (askedQty(a) ?? 0), 0),
                  'piece',
                )}
                .
              </p>
            ) : (
              <p className={sheet.wrong} role="status">
                {problem}
              </p>
            )}
            <SendRequest ready={ready} message={message} />
            <p className={sheet.note}>
              الطلب مش بيغيّر الرصيد. لما الشركة تاخد الأصناف، سجّلها في{' '}
              <Link to="/company-return/new">إذن مرتجع</Link>.
            </p>
          </div>
          <RequestPaper company={company} asked={asked} />
        </>
      )}
    </ReportShell>
  )
}
