import { useMemo, type ReactNode } from 'react'
import { useData } from '../../data/DataProvider'
import { restoreChanges } from '../../data/restoreChanges'
import type { RestoreSummary } from '../../data/restoreWriter'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import { backupDiffs } from '../../domain/itemDiffs'
import { FIELD_LABELS } from '../../domain/itemEdits'
import { formatMoney } from '../../domain/money'
import type { EntryKind } from '../../domain/types'
import type { BackupEntry, BackupRead } from '../../excel/readBackup'
import { Bdi } from '../components/Bdi'
import { FieldText } from './FieldText'
import styles from './Exports.module.css'
import own from './RestorePreview.module.css'

const SHOWN = 30

const KIND: Readonly<Record<EntryKind, string>> = {
  receipt: 'استلام',
  issue: 'صرف',
  manual: 'مرتجع أو تسوية',
  cancel: 'إلغاء مستند',
  import: 'حركات من الإكسيل',
  count: 'جرد',
}

/** What a person knows the document by: its number, and who it was from or for. */
function EntryName({ entry }: { readonly entry: BackupEntry }) {
  const number = entry.receipt?.deliveryNo ?? entry.issue?.number ?? null
  const party = entry.receipt?.supplier ?? entry.issue?.rep ?? ''
  return (
    <>
      {KIND[entry.kind]} {number === null ? null : <Bdi>{number}</Bdi>}{' '}
      {party === '' ? '' : `(${party}) `}
      <Bdi>{formatDay(entry.businessDate)}</Bdi>
    </>
  )
}

interface MoreProps<T> {
  readonly title: string
  readonly rows: readonly T[]
  readonly keyOf: (row: T) => string
  readonly children: (row: T) => ReactNode
}

/** A list folded under its count; a long one is cut, and says so. */
function More<T>({ title, rows, keyOf, children }: MoreProps<T>) {
  if (rows.length === 0) return null
  return (
    <details className={own.more}>
      <summary>
        {title} ({rows.length})
      </summary>
      <ul>
        {rows.slice(0, SHOWN).map((row) => (
          <li key={keyOf(row)}>{children(row)}</li>
        ))}
        {rows.length > SHOWN ? <li>… و {rows.length - SHOWN} كمان</li> : null}
      </ul>
    </details>
  )
}

const ItemLabel = ({ code, name }: { readonly code: string; readonly name: string }) => (
  <>
    {name} (<Bdi>{code}</Bdi>)
  </>
)

/** Whether the file is whole, as far as it can tell. */
function Soundness({ read }: { readonly read: BackupRead }) {
  const { doubts, itemless, manifest, entries } = read
  const last = entries.reduce((day, e) => (e.businessDate > day ? e.businessDate : day), '')
  const made = manifest ? formatDay(cairoToday(new Date(manifest.madeAtMs))) : null
  return (
    <>
      {doubts.length > 0 ? (
        <div className={styles.warning} role="alert" data-testid="restore-doubts">
          <p className={own.lead}>الملف ناقص أو اتغيّر بعد ما اتعمل:</p>
          <ul>
            {doubts.slice(0, SHOWN).map((d) => (
              <li key={d}>{d}</li>
            ))}
            {doubts.length > SHOWN ? <li>… و {doubts.length - SHOWN} كمان</li> : null}
          </ul>
          <p className={own.lead}>لو عندك نسخة تانية، جرّبها الأول.</p>
        </div>
      ) : manifest ? (
        <p className={styles.done} data-testid="restore-sound">
          الملف سليم وكامل.
        </p>
      ) : (
        <p className={styles.warning} data-testid="restore-unknown">
          البيانات اللي في الملف مقروءة، بس النسخة دي قديمة ومش مكتوب فيها كان فيها كام مستند، فمش
          هنقدر نتأكد إنها كاملة. راجع الأعداد تحت.
        </p>
      )}
      {itemless.length > 0 ? (
        <p className={styles.warning} data-testid="restore-itemless">
          في النسخة حركات على أصناف بياناتها مش فيها:{' '}
          <Bdi>{itemless.slice(0, SHOWN).join(', ')}</Bdi>. لو الأصناف دي مش في البرنامج، حركاتها مش
          هتظهر في الأرصدة.
        </p>
      ) : null}
      <p className={styles.note}>
        {made ? (
          <>
            النسخة اتعملت يوم <Bdi>{made}</Bdi>.{' '}
          </>
        ) : null}
        {last === '' ? (
          'مفيهاش مستندات.'
        ) : (
          <>
            آخر مستند فيها بتاريخ <Bdi>{formatDay(last)}</Bdi>.
          </>
        )}
      </p>
    </>
  )
}

export interface RestorePreviewProps {
  readonly read: BackupRead
  readonly summary: RestoreSummary
}

/** Before anything is written: whether the file is whole, what will change, and what will not. */
export function RestorePreview({ read, summary }: RestorePreviewProps) {
  const { stored } = useData()
  const changes = useMemo(() => restoreChanges(stored, summary.added), [stored, summary.added])
  const kept = useMemo(() => backupDiffs(read.items, stored.items), [read.items, stored.items])
  const documents = useMemo(
    () => [...summary.added.entries].sort((a, b) => b.postedAtMs - a.postedAtMs),
    [summary.added.entries],
  )
  return (
    <>
      <Soundness read={read} />
      <ul className={styles.list} aria-label="ملخص الاستعادة" data-testid="restore-summary">
        <li>
          أصناف هتتضاف: <b>{summary.itemsToWrite}</b> (موجود قبل كده: {summary.itemsSkipped})
        </li>
        <li>
          حركات هتتضاف: <b>{summary.movementsToWrite}</b> (موجود قبل كده: {summary.movementsSkipped}
          )
        </li>
        <li>
          مستندات هتتضاف: <b>{summary.entriesToWrite}</b>
        </li>
        {summary.draftsToWrite > 0 ? (
          <li>
            مسودات هتتضاف: <b>{summary.draftsToWrite}</b>
          </li>
        ) : null}
        {summary.photosToWrite > 0 ? (
          <li>
            صور هتتضاف: <b>{summary.photosToWrite}</b> (الحجم الصغير)
          </li>
        ) : null}
        {summary.ordersToWrite > 0 ? (
          <li>
            سجلات طلبات هتتضاف: <b>{summary.ordersToWrite}</b>
          </li>
        ) : null}
        {summary.pastOrdersToWrite > 0 ? (
          <li>
            طلبات قديمة هتتضاف: <b>{summary.pastOrdersToWrite}</b>
          </li>
        ) : null}
        {summary.kitsToWrite > 0 ? (
          <li>
            أطقم هتتضاف: <b>{summary.kitsToWrite}</b>
          </li>
        ) : null}
        {summary.settlementsToWrite > 0 ? (
          <li>
            تسويات ناقص هتتضاف: <b>{summary.settlementsToWrite}</b>
          </li>
        ) : null}
        {summary.parityWeeksToWrite > 0 ? (
          <li>
            مقارنات بالإكسيل هتتضاف: <b>{summary.parityWeeksToWrite}</b>
          </li>
        ) : null}
        {summary.settings ? <li>الإعدادات وسجل اللصق في الإكسيل هيرجعوا.</li> : null}
      </ul>
      {read.settings === null ? (
        <p className={styles.warning} role="alert">
          النسخة دي قديمة ومفيهاش سجل السطور اللي اتلصقت في الإكسيل. بعد الاستعادة، السطور دي هتظهر
          تاني في التصدير. راجعها قبل ما تلصق عشان ما تتكررش.
        </p>
      ) : null}
      {summary.photosRefused > 0 ? (
        <p className={styles.warning} role="alert">
          في النسخة {summary.photosRefused} صورة مش هترجع دلوقتي، لأن قواعد السيرفر قديمة. انشر نسخة
          البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
      {summary.pastOrdersRefused > 0 ? (
        <p className={styles.warning} role="alert">
          في النسخة {summary.pastOrdersRefused} طلب قديم مش هيرجع دلوقتي، لأن قواعد السيرفر قديمة.
          انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
      {summary.kitsRefused > 0 ? (
        <p className={styles.warning} role="alert">
          في النسخة {summary.kitsRefused} طقم مش هيرجع دلوقتي، لأن قواعد السيرفر قديمة. انشر نسخة
          البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
      {summary.settlementsRefused > 0 ? (
        <p className={styles.warning} role="alert">
          في النسخة {summary.settlementsRefused} تسوية ناقص مش هترجع دلوقتي، لأن قواعد السيرفر
          قديمة. انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
      {summary.parityWeeksRefused > 0 ? (
        <p className={styles.warning} role="alert">
          في النسخة {summary.parityWeeksRefused} مقارنة بالإكسيل مش هترجع دلوقتي، لأن قواعد السيرفر
          قديمة. انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
      {summary.ordersRefused > 0 ? (
        <p className={styles.warning} role="alert">
          في النسخة {summary.ordersRefused} طلب في الطريق مش هيرجع دلوقتي، لأن قواعد السيرفر قديمة.
          انشر نسخة البرنامج الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
        </p>
      ) : null}
      <div className={own.changes} data-testid="restore-changes">
        <More title="أرصدة هتتغيّر" rows={changes.stock} keyOf={(r) => r.code}>
          {(r) => (
            <>
              <ItemLabel {...r} />: من <Bdi>{r.before}</Bdi> إلى <Bdi>{r.after}</Bdi>
            </>
          )}
        </More>
        <More title="أسعار هتتغيّر" rows={changes.prices} keyOf={(r) => r.code}>
          {(r) => (
            <>
              <ItemLabel {...r} />: من <Bdi>{formatMoney(r.beforeMinor)}</Bdi> إلى{' '}
              <Bdi>{formatMoney(r.afterMinor)}</Bdi>
            </>
          )}
        </More>
        <More title="الأصناف اللي هتتضاف" rows={changes.newItems} keyOf={(r) => r.code}>
          {(r) => (
            <>
              <ItemLabel {...r} />: رصيده هيبقى <Bdi>{r.balance}</Bdi>
            </>
          )}
        </More>
        <More title="المستندات اللي هتتضاف" rows={documents} keyOf={(e) => e.id}>
          {(e) => <EntryName entry={e} />}
        </More>
        <More
          title="أصناف مختلفة عن النسخة، وهتفضل زي ما هي في البرنامج"
          rows={kept}
          keyOf={(d) => d.item.code}
        >
          {(d) => (
            <>
              <ItemLabel code={d.item.code} name={d.item.nameAr} />
              {d.fields.map((f) => (
                <span key={f.field} className={own.field}>
                  {f.field === 'gtins' ? 'الباركود' : FIELD_LABELS[f.field]}: في البرنامج{' '}
                  <FieldText field={f.field} value={f.here} />، وفي النسخة{' '}
                  <FieldText field={f.field} value={f.file} />
                </span>
              ))}
            </>
          )}
        </More>
        {summary.entriesOnlyHere > 0 ? (
          <p className={styles.note}>
            مستندات في البرنامج ومش في النسخة: {summary.entriesOnlyHere}. هتفضل زي ما هي.
          </p>
        ) : null}
      </div>
    </>
  )
}
