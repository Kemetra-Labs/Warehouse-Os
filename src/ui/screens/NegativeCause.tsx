import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { formatDay } from '../../domain/fieldInput'
import type { IssuedBatch, NegativeTrail, OpenDelivery, PostedReceipt } from '../../domain/negative'
import { Button } from '../components/Button'
import styles from './Adjust.module.css'
import { docNo } from '../../domain/itemLabel'

/** Why the book is below zero. Only a count of the shelf is put right by a settlement. */
export type Cause = 'delivery' | 'wrong-receipt' | 'return' | 'wrong-issue' | 'counted'

const CAUSES: readonly { readonly value: Cause; readonly label: string }[] = [
  { value: 'delivery', label: 'بضاعة وصلت وما اتسجّلتش' },
  { value: 'wrong-receipt', label: 'استلام اتسجّل غلط' },
  { value: 'return', label: 'حاجة رجعت وما اتسجّلتش' },
  { value: 'wrong-issue', label: 'صرف اتسجّل غلط' },
  { value: 'counted', label: 'حاجة تانية أو مش عارف، هعدّ الرف' },
]

const company = (name: string): string => (name === '' ? 'استلام من غير اسم شركة' : name)

function Deliveries({ deliveries }: { readonly deliveries: readonly OpenDelivery[] }) {
  return (
    <ul className={styles.trail} aria-label="استلامات لسه ما اتعمدتش">
      {deliveries.map((d) => (
        <li key={d.id}>
          <Link to={`/receive/${d.id}`}>
            <b>{company(d.supplier)}</b>
            <small>
              مسودة يوم {formatDay(d.day)} ·{' '}
              {d.counted > 0
                ? `فيها ${d.counted} من الصنف ده`
                : `${d.invoiced} في الفاتورة ولسه ما اتعدّش`}
            </small>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Receipts({ receipts }: { readonly receipts: readonly PostedReceipt[] }) {
  return (
    <ul className={styles.trail} aria-label="آخر استلامات فيها الصنف">
      {receipts.map((r) => (
        <li key={r.id}>
          <Link to={`/receive/${r.id}`}>
            <b>
              {company(r.supplier)}
              {r.deliveryNo === '' ? '' : ` · إذن ${docNo(r.deliveryNo)}`}
            </b>
            <small>
              {formatDay(r.day)} · اتسجّل فيها {r.qty}
            </small>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Batches({ batches }: { readonly batches: readonly IssuedBatch[] }) {
  return (
    <ul className={styles.trail} aria-label="آخر دفعات صرف فيها الصنف">
      {batches.map((b) => (
        <li key={b.id}>
          <Link to={`/issue/${b.id}`}>
            <b>
              دفعة {b.number}
              {b.rep.trim() === '' ? '' : ` · ${b.rep}`}
            </b>
            <small>
              {formatDay(b.day)} · لسه برّه منها {b.qty}
            </small>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Crossed({ trail }: { readonly trail: NegativeTrail }) {
  const { crossed } = trail
  if (!crossed) return null
  return (
    <p>
      نزل تحت الصفر يوم {formatDay(crossed.day)} بحركة نقّصت {crossed.qty}
      {crossed.label === '' ? null : (
        <>
          {' · '}
          {crossed.link === null ? crossed.label : <Link to={crossed.link}>{crossed.label}</Link>}
        </>
      )}
      {crossed.reason === null ? '' : `. السبب المكتوب وقتها: ${crossed.reason}`}
    </p>
  )
}

const DOUBLE = 'لو سوّيت الرصيد وبعدين اعتمدت الاستلام، الكمية هتتحسب مرتين.'
const COPY = 'وبعدها دوس «اعمل نسخة مصححة»'

function DraftsUnknown() {
  return (
    <p>
      مسودات الاستلام لسه ما اتحمّلتش كلها. بصّ عليها في <Link to="/documents">المستندات</Link>{' '}
      الأول.
    </p>
  )
}

interface NegativeCauseProps {
  readonly code: string
  readonly trail: NegativeTrail
  readonly draftsKnown: boolean
  readonly cause: Cause | null
  readonly onPick: (cause: Cause) => void
}

function Advice({ code, trail, draftsKnown, cause, onPick }: NegativeCauseProps): ReactNode {
  const { deliveries, receipts, batches } = trail
  const older = (
    <p>
      مش هنا؟ <Link to={`/items/${code}`}>شوف كل حركات الصنف</Link>
    </p>
  )
  const countInstead = <Button onClick={() => onPick('counted')}>عدّ الرف وسوّي الرصيد</Button>
  switch (cause) {
    case null:
      return null
    case 'delivery':
      return (
        <>
          <p>سجّل الاستلام، والكمية هتتضاف على الرصيد. {DOUBLE}</p>
          {draftsKnown ? null : <DraftsUnknown />}
          {deliveries.length === 0 ? null : <Deliveries deliveries={deliveries} />}
          <Link to="/receive" className={styles.go}>
            سجّل استلام جديد
          </Link>
        </>
      )
    case 'wrong-receipt':
      return (
        <>
          {receipts.length === 0 ? (
            <p>مفيش استلام معتمد فيه الصنف ده.</p>
          ) : (
            <>
              <p>
                الكمية اتسجّلت غلط: افتح الاستلام، الغيه، {COPY}. ما تسجّلوش من الأول فوق القديم.
              </p>
              <Receipts receipts={receipts} />
            </>
          )}
          <p>
            اتسجّل على صنف تاني بالغلط؟ هتلاقي الاستلام في <Link to="/documents">المستندات</Link>.
          </p>
          {countInstead}
        </>
      )
    case 'return':
      return batches.length === 0 ? (
        <p>مفيش دفعة صرف باينة هنا للصنف ده. اكتب المرتجع هنا تحت.</p>
      ) : (
        <>
          <p>افتح الدفعة اللي رجع منها وسجّل المرتجع عليها. لو مش عارف الدفعة، اكتبه هنا تحت.</p>
          <Batches batches={batches} />
        </>
      )
    case 'wrong-issue':
      return batches.length === 0 ? (
        <>
          <p>مفيش دفعة صرف تتصلّح هنا: الصرف من ملف الإكسيل، أو اتلغى، أو رجع كله.</p>
          {countInstead}
        </>
      ) : (
        <>
          <p>صنف مكان صنف أو كمية غلط: افتح الدفعة، الغيها، {COPY}.</p>
          <Batches batches={batches} />
          {older}
        </>
      )
    case 'counted':
      return (
        <>
          <p>عدّ اللي على الرف واكتبه. التسوية هتخلّي الدفتر زي الرف بالظبط.</p>
          {draftsKnown ? null : <DraftsUnknown />}
          {deliveries.length === 0 ? null : (
            <>
              <p>فيه استلام لسه ما اتعمدش فيه الصنف ده. اعتمده الأول. {DOUBLE}</p>
              <Deliveries deliveries={deliveries} />
            </>
          )}
        </>
      )
  }
}

/** Asks why the balance is below zero, and points to what puts it right. */
export function NegativeCause(props: NegativeCauseProps) {
  const { trail, cause, onPick } = props
  return (
    <div className={styles.why}>
      <Crossed trail={trail} />
      <fieldset className={styles.choice}>
        <legend>الرصيد بالسالب ليه؟</legend>
        {CAUSES.map((c) => (
          <label key={c.value} className={styles.option}>
            <input
              type="radio"
              name="negative-cause"
              checked={cause === c.value}
              onChange={() => onPick(c.value)}
            />
            {c.label}
          </label>
        ))}
      </fieldset>
      <div className={styles.advice} aria-live="polite">
        <Advice {...props} />
      </div>
    </div>
  )
}
