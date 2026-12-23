import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { formatDay } from '../../domain/fieldInput'
import type { IssuedBatch, NegativeTrail, OpenDelivery } from '../../domain/negative'
import styles from './Adjust.module.css'

/** Why the book is below zero. Only a count of the shelf is put right by a settlement. */
export type Cause = 'delivery' | 'return' | 'wrong-issue' | 'counted'

const CAUSES: readonly { readonly value: Cause; readonly label: string }[] = [
  { value: 'delivery', label: 'بضاعة وصلت وما اتسجّلتش' },
  { value: 'return', label: 'حاجة رجعت وما اتسجّلتش' },
  { value: 'wrong-issue', label: 'صرف اتسجّل غلط' },
  { value: 'counted', label: 'مش عارف، هعدّ الرف' },
]

function Deliveries({ deliveries }: { readonly deliveries: readonly OpenDelivery[] }) {
  return (
    <ul className={styles.trail} aria-label="استلامات لسه ما اتعمدتش">
      {deliveries.map((d) => (
        <li key={d.id}>
          <Link to={`/receive/${d.id}`}>
            <b>{d.supplier === '' ? 'استلام من غير اسم شركة' : d.supplier}</b>
            <small>
              مسودة يوم {formatDay(d.day)} · فيها {d.qty} من الصنف ده
            </small>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Batches({ batches }: { readonly batches: readonly IssuedBatch[] }) {
  if (batches.length === 0) return <p>مفيش دفعات صرف متسجّلة فيها الصنف ده.</p>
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
              {formatDay(b.day)} · اتصرف فيها {b.qty}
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

const DOUBLE = 'لو سوّيت الرصيد وبعدين سجّلت الاستلام، الكمية هتتحسب مرتين.'

function advice(cause: Cause, trail: NegativeTrail): ReactNode {
  const { deliveries, batches } = trail
  if (cause === 'delivery') {
    return (
      <>
        <p>سجّل الاستلام والرصيد هيتظبط لوحده. {DOUBLE}</p>
        {deliveries.length === 0 ? null : <Deliveries deliveries={deliveries} />}
        <Link to="/receive" className={styles.go}>
          سجّل استلام جديد
        </Link>
      </>
    )
  }
  if (cause === 'return') {
    return (
      <>
        <p>افتح الدفعة اللي رجع منها وسجّل المرتجع عليها. لو مش عارف الدفعة، اكتبه هنا تحت.</p>
        <Batches batches={batches} />
      </>
    )
  }
  if (cause === 'wrong-issue') {
    return (
      <>
        <p>صنف مكان صنف أو كمية غلط: افتح الدفعة، الغيها، وبعدها دوس «اعمل نسخة مصححة».</p>
        <Batches batches={batches} />
      </>
    )
  }
  return (
    <>
      <p>عدّ اللي على الرف واكتبه. التسوية هتخلّي الدفتر زي الرف بالظبط.</p>
      {deliveries.length === 0 ? null : (
        <>
          <p>فيه استلام لسه ما اتعمدش فيه الصنف ده. اعتمده الأول. {DOUBLE}</p>
          <Deliveries deliveries={deliveries} />
        </>
      )}
    </>
  )
}

interface NegativeCauseProps {
  readonly trail: NegativeTrail
  readonly cause: Cause | null
  readonly onPick: (cause: Cause) => void
}

/** Asks why the balance is below zero, and points to what puts it right. */
export function NegativeCause({ trail, cause, onPick }: NegativeCauseProps) {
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
      {cause === null ? null : advice(cause, trail)}
    </div>
  )
}
