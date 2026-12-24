import type { Refusal, RefusalCause } from '../../data/refused'
import type { UnsentView } from '../../data/unsent'
import { formatDay } from '../../domain/fieldInput'
import { formatMoney } from '../../domain/money'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import styles from './Unsent.module.css'

const WHY: Readonly<Record<RefusalCause, string>> = {
  conflict:
    'المستند ده اتعتمد من جهاز تاني بأرقام مختلفة. اللي على السيرفر هو المحسوب، واللي هنا ما اتحسبش. راجع الفرق، ولو محتاج سجّل تسوية.',
  unreadable: 'بيانات المستند ده تالفة على الجهاز وما ينفعش يتبعت. صدّره لإكسيل وبعدين الغيه.',
  unsure: 'النت قطع قبل ما نتأكد إن السيرفر سجّل المستند. ابعته تاني: لو كان وصل مش هيتحسب مرتين.',
  'signed-out': 'تسجيل الدخول كان منتهي وقت الإرسال. اتأكد إنك داخل بحسابك وابعته تاني.',
  account:
    'المستند ده اتسجّل بحساب غير اللي إنت داخل بيه، والسيرفر ما بيقبلش كده. لازم يتسجّل من تاني بحسابك.',
  'no-target':
    'المستند الأصلي اللي ده تابع ليه مش متسجّل على السيرفر. لو الأصلي متعلّق هنا، ابعته الأول وبعدين ارجع لده. ولو الأصلي ملغي، الغي ده كمان.',
  stale:
    'حصل بعده شغل تاني على نفس المستند أو الصنف، فلو اتبعت زي ما هو الرصيد هيطلع غلط. الغيه، ولو لسه محتاجه سجّله من جديد.',
  'too-large': 'المستند فيه أكتر من 500 سطر، وده أكتر من اللي السيرفر بيقبله. قسّمه على مستندين.',
  'long-reason': 'سبب الإلغاء أطول من اللي السيرفر بيقبله. افتح المستند والغيه تاني بسبب أقصر.',
  invalid: 'فيه بيانات ناقصة أو مكتوبة غلط في المستند، والسيرفر ما قبلهاش.',
  rules:
    'ما لقيناش غلط في المستند نفسه. غالباً قواعد السيرفر أقدم من الأبلكيشن ومحتاجة تتحدّث (npm run deploy). حدّثها وابعته تاني.',
  other:
    'السيرفر رفض المستند ده وما قالش ليه. ابعته تاني، ولو اترفض برضه ابعت الرسالة اللي في التفاصيل للي بيظبط الأبلكيشن.',
}
const EDITED = 'المسودة بتاعته مختلفة عن اللي اترفض، فمش هينفع يتبعت زي ما هو. افتحه واعتمده.'
const RECOUNT = 'الأرصدة ممكن تكون اتغيّرت من وقت الجرد. افتحه وراجعه واعتمده من تاني.'
const LANDED = 'المستند ده موجود على السيرفر ومحسوب في الأرصدة.'
const REVIEWED = 'راجعته قبل كده. ما اتحسبش في الأرصدة، وبياناته محفوظة هنا للرجوع ليها.'
const DROPPED = 'لغيته قبل ما يتبعت. ما اتحسبش في الأرصدة، وبياناته محفوظة هنا لو احتجته.'
const WAITING = 'مستنية النت. هتتبعت لوحدها أول ما يرجع.'

function Lines({ view }: { readonly view: UnsentView }) {
  if (view.lines.length === 0) return <p className={styles.empty}>مفيش حركات مقروءة في المستند.</p>
  return (
    <table className={styles.lines}>
      <caption className={styles.hidden}>حركات المستند</caption>
      <thead>
        <tr>
          <th scope="col">الصنف</th>
          <th scope="col">الكمية</th>
          <th scope="col">السعر</th>
        </tr>
      </thead>
      <tbody>
        {view.lines.map((l, i) => (
          <tr key={`${l.itemCode}-${i}`}>
            <td>
              {l.name !== l.itemCode ? `${l.name} · ` : ''}
              <Bdi>{l.itemCode}</Bdi>
              {l.batchNo ? (
                <small>
                  {' '}
                  تشغيلة <Bdi>{l.batchNo}</Bdi>
                </small>
              ) : null}
            </td>
            <td>
              <Bdi>{l.qty}</Bdi>
            </td>
            <td>
              <Bdi>{formatMoney(l.priceMinor)}</Bdi>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const CHIPS: Readonly<Record<UnsentView['status'], { label: string; glyph: string }>> = {
  failed: { label: 'فشل الإرسال', glyph: 'M3 3l6 6M9 3l-6 6' },
  pending: { label: 'مستنية النت', glyph: 'M6 3v3.5l2 1.5' },
  reviewed: { label: 'اتراجع', glyph: 'M2.5 6.5l2.5 2.5 4.5-5.5' },
  dropped: { label: 'اتلغى', glyph: 'M2.5 6h7' },
}

function messageOf({ view, refusal, landed }: UnsentCardProps): string {
  if (view.status === 'pending') return WAITING
  if (view.status === 'reviewed') return REVIEWED
  if (view.status === 'dropped') return landed ? LANDED : DROPPED
  return refusal ? WHY[refusal.cause] : WHY.other
}

export interface CardActions {
  readonly onRetry: () => void
  readonly onFix: () => void
  readonly onDrop: () => void
  readonly onRestore: () => void
  readonly onReviewed: () => void
  readonly onExport: () => void
}

export interface UnsentCardProps extends CardActions {
  /** The first refused document: its next step is the screen's one reversed button. */
  readonly primary: boolean
  readonly view: UnsentView
  /** Why it was refused; null unless it was. */
  readonly refusal: Refusal | null
  readonly note: string | null
  /** The server has a document under this id, whatever was done here. */
  readonly landed: boolean
}

function RefusedActions({ primary, refusal, ...on }: UnsentCardProps & { refusal: Refusal }) {
  const { cause, canRetry, onServer, fix } = refusal
  if (cause === 'conflict') {
    return (
      <Button variant={primary ? 'primary' : 'secondary'} onClick={on.onReviewed}>
        تمام، راجعت
      </Button>
    )
  }
  return (
    <>
      {canRetry ? (
        <Button variant={primary ? 'primary' : 'secondary'} onClick={on.onRetry}>
          إعادة المحاولة
        </Button>
      ) : null}
      {fix ? (
        <Button variant={primary && !canRetry ? 'primary' : 'secondary'} onClick={on.onFix}>
          {fix.kind === 'open' ? 'افتح المستند الأصلي' : 'صلّحه'}
        </Button>
      ) : null}
      {onServer ? null : (
        <Button variant="danger" onClick={on.onDrop}>
          الغيه
        </Button>
      )}
    </>
  )
}

/** One document of the unsent screen: what became of it, why, and what can be done. */
export function UnsentCard(props: UnsentCardProps) {
  const { view, refusal, note } = props
  const failed = view.status === 'failed'
  const edited = refusal?.fix?.kind === 'draft' && refusal.fix.draft === 'edited'
  const recount = view.kind === 'count' && refusal?.fix?.kind === 'draft' && !edited
  return (
    <article
      className={`${styles.card} ${failed ? styles.failed : ''}`}
      data-status={view.status}
      aria-label={`${view.title} ${view.subtitle}`}
    >
      <header className={styles.head}>
        <div>
          <h2 className={styles.name}>{view.title}</h2>
          <p className={styles.meta}>
            {view.subtitle}
            {view.businessDate ? ` · ${formatDay(view.businessDate)}` : ''}
          </p>
        </div>
        <span className={styles.chip}>
          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
            <path d={CHIPS[view.status].glyph} />
          </svg>
          {CHIPS[view.status].label}
        </span>
      </header>
      <p className={failed ? styles.reason : styles.muted}>{messageOf(props)}</p>
      {edited ? <p className={styles.reason}>{EDITED}</p> : null}
      {recount ? <p className={styles.reason}>{RECOUNT}</p> : null}
      {note ? (
        <p className={styles.reason} role="alert">
          {note}
        </p>
      ) : null}
      <details className={styles.details}>
        <summary>التفاصيل ({view.lines.length} حركة)</summary>
        {view.error ? (
          <p className={styles.error}>
            <Bdi>{view.error}</Bdi>
          </p>
        ) : null}
        <Lines view={view} />
      </details>
      <div className={styles.actions}>
        {refusal ? <RefusedActions {...props} refusal={refusal} /> : null}
        {view.status === 'dropped' && !props.landed ? (
          <Button onClick={props.onRestore}>رجّعه</Button>
        ) : null}
        <Button onClick={props.onExport}>تصدير لإكسيل</Button>
      </div>
    </article>
  )
}
