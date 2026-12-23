import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { useLedger } from '../../../data/useLedger'
import {
  knownBatches,
  similarBatches,
  traceBatch,
  type BatchTrace,
  type TracedIssue,
} from '../../../domain/batchTrace'
import { formatDay, formatExpiry } from '../../../domain/fieldInput'
import { describeDocument } from '../../../domain/itemHistory'
import { Bdi } from '../../components/Bdi'
import { ItemName } from '../../components/ItemName'
import { ReportShell } from './ReportShell'
import styles from './Reports.module.css'

/** The paper goes out on its own, so what limits it is printed with it. */
const facts = `${styles.totals} ${styles.keep}`
const explain = `${styles.explain} ${styles.keep}`
const notice = `${styles.notice} ${styles.keep}`

function Issues({ issues }: { readonly issues: readonly TracedIssue[] }) {
  return (
    <ul className={styles.plain}>
      {issues.map((b) => (
        <li key={b.batchId} className={styles.card}>
          <span className={styles.cardText}>
            <b>
              <Link to={`/issue/${b.batchId}`}>دفعة {b.number}</Link> · {b.rep}
            </b>
            <small>
              {formatDay(b.day)}
              {b.permits.length > 0 ? ` · أذون ${b.permits.join('، ')}` : ''}
            </small>
          </span>
          <span className={styles.ask}>
            <small>اتصرف</small>
            <strong>{b.issued}</strong>
            {b.returned > 0 ? <small>رجع {b.returned}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Trace({ trace: t }: { readonly trace: BatchTrace }) {
  const id = `trace-${t.item.code}`
  const since = t.issues.filter((b) => !b.beforeReceipt)
  const before = t.issues.filter((b) => b.beforeReceipt)
  return (
    <section className={styles.group} aria-labelledby={id}>
      <h2 id={id} className={styles.h2}>
        <Link to={`/items/${t.item.code}`}>
          <ItemName item={t.item} />
        </Link>
      </h2>
      <p className={explain}>
        <Bdi>{t.item.code}</Bdi> · تشغيلة <Bdi>{t.batchNo}</Bdi>
        {t.expiries.length > 0 ? ` · صلاحية ${t.expiries.map(formatExpiry).join('، ')}` : ''}
      </p>
      <dl className={facts}>
        <div>
          <dt>اتستلم منها</dt>
          <dd>{t.received}</dd>
        </div>
        <div>
          <dt>رصيد الصنف كله</dt>
          <dd>
            <Bdi>{t.balance}</Bdi>
          </dd>
        </div>
        <div className={styles.wideTotal}>
          <dt>بالكتير لسه في المخزن من المسجّل بالرقم ده</dt>
          <dd>{t.atMost ?? 'مش معروف، بص على الرف'}</dd>
        </div>
      </dl>
      {t.sentBack > 0 ? (
        <p className={notice}>رجع للشركة من التشغيلة دي {t.sentBack} بإذن مرتجع.</p>
      ) : null}
      {t.sentBackUnnamed > 0 ? (
        <p className={notice}>
          ورجع للشركة من الصنف {t.sentBackUnnamed} من غير رقم تشغيلة، وممكن يكون فيهم منها.
        </p>
      ) : null}
      {t.lent > 0 ? (
        <p className={notice}>ومن التشغيلة دي {t.lent} على الأقل سلف عند مستشفيات تانية. بلّغهم.</p>
      ) : null}
      {t.unnumbered > 0 ? (
        <p className={notice}>
          دخل من الصنف ده {t.unnumbered} من غير رقم تشغيلة، وممكن يكون فيهم منها. بص على كل العلب
          اللي على الرف.
        </p>
      ) : null}
      <h3 className={styles.h3}>جات منين</h3>
      <ul className={styles.plain}>
        {t.receipts.map((r) => {
          const doc = describeDocument(r.movement)
          return (
            <li key={r.id} className={styles.card}>
              <span className={styles.cardText}>
                <b>{r.supplier === '' ? 'من غير شركة' : r.supplier}</b>
                <small>
                  {formatDay(r.day)} ·{' '}
                  {doc.link ? <Link to={doc.link}>{doc.label}</Link> : doc.label}
                  {r.cancelled ? ' · الاستلام ده اتلغى' : ''}
                </small>
              </span>
              <span className={styles.ask}>
                <small>{r.cancelled ? 'اتلغى' : 'استلام'}</small>
                <strong>{r.qty}</strong>
              </span>
            </li>
          )
        })}
      </ul>
      <h3 className={styles.h3}>الصنف اتصرف لمين من يومها</h3>
      {since.length === 0 ? (
        <p className={styles.empty}>
          مفيش دفعة صرف على التطبيق خرج فيها الصنف من يوم ما التشغيلة اتسجلت.
        </p>
      ) : (
        <Issues issues={since} />
      )}
      {before.length > 0 ? (
        <>
          <h3 className={styles.h3}>اتصرف قبل تسجيل الاستلام والرصيد مش مكفي</h3>
          <p className={explain}>ممكن العلب كانت وصلت ولسه ما اتسجلتش.</p>
          <Issues issues={before} />
        </>
      ) : null}
      {t.importedIssues > 0 ? (
        <p className={notice}>
          غير دول، اتصرف من الصنف {t.importedIssues} في ملف الإكسيل القديم. دوّر على أذونهم في
          الملف.
        </p>
      ) : null}
      {t.writtenOff > 0 ? (
        <p className={notice}>
          ونقص من الصنف {t.writtenOff} بالتسوية أو الجرد من غير دفعة صرف، فمش معروف راحوا لمين.
        </p>
      ) : null}
    </section>
  )
}

/** تتبّع تشغيلة: a company or the drug authority recalls a batch; what of it is here, and where it went. */
export default function TraceBatch() {
  const { movements, issueBatches } = useData()
  const { rows } = useLedger()
  const [params, setParams] = useSearchParams()
  const batchNo = params.get('no') ?? ''
  const known = useMemo(() => knownBatches(movements), [movements])
  const similar = useMemo(() => similarBatches(batchNo, known), [batchNo, known])
  const traces = useMemo(
    () => traceBatch({ batchNo, rows, movements, issueBatches }),
    [batchNo, rows, movements, issueBatches],
  )
  return (
    <ReportShell
      title="تتبّع تشغيلة"
      subtitle={
        batchNo.trim() === '' ? undefined : (
          <>
            تشغيلة رقم <Bdi>{batchNo.trim()}</Bdi>
          </>
        )
      }
      signatures={['أمين المخزن', 'المراجع']}
      empty={traces.length === 0}
      portrait
      controls={
        <label className={styles.field}>
          <span>رقم التشغيلة</span>
          <input
            type="text"
            dir="ltr"
            autoComplete="off"
            list="known-batches"
            value={batchNo}
            onChange={(e) =>
              setParams(e.target.value === '' ? {} : { no: e.target.value }, { replace: true })
            }
          />
          <datalist id="known-batches">
            {known.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </label>
      }
    >
      <div role="status">
        {traces.length > 0 ? (
          <p className={explain}>
            الصرف مش بيسجّل التشغيلة، فالدفعات اللي تحت ممكن تكون أخدت منها، مش أكيد. بص على الرف
            واتأكد من الرقم على العلبة.
          </p>
        ) : (
          <p className={styles.empty}>
            {batchNo.trim() === ''
              ? 'اكتب رقم التشغيلة المكتوب في إشعار السحب.'
              : 'الرقم ده ما اتسجلش في أي استلام. اللي اتستلم من غير رقم تشغيلة مش هيظهر هنا، فبص على الرف كمان.'}
          </p>
        )}
        {similar.length > 0 ? (
          <p className={notice}>
            فيه أرقام شبهه، شوف لو هي نفسها:{' '}
            {similar.map((b, i) => (
              <span key={b}>
                {i > 0 ? '، ' : ''}
                <Link to={`?no=${encodeURIComponent(b)}`} replace>
                  <Bdi>{b}</Bdi>
                </Link>
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {traces.map((t) => (
        <Trace key={t.item.code} trace={t} />
      ))}
    </ReportShell>
  )
}
