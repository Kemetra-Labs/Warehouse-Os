import { useEffect, useRef, useState } from 'react'
import { useOnline } from '../../app/useOnline'
import { useData } from '../../data/DataProvider'
import { useParityWeeks } from '../../data/ParityWeeksProvider'
import { isServerLedger, saveParityWeek } from '../../data/repos/parityWeeks'
import { settleQuickly } from '../../data/settle'
import { countOf } from '../../domain/arabicCount'
import { cairoToday } from '../../domain/dates'
import { formatDay } from '../../domain/fieldInput'
import {
  parityWeek,
  retirement,
  WEEKS_TO_RETIRE,
  type ParityWeek,
  type WeekState,
} from '../../domain/parityWeeks'
import type { ParityReport } from '../../excel/parity'
import { Bdi } from '../components/Bdi'
import { useNow } from '../useNow'
import styles from './ExcelRetirement.module.css'

const SHOWN_WEEKS = 8

type Saving = 'saved' | 'pending' | 'failed'

const NOTES: Readonly<Record<Saving, string>> = {
  saved: 'نتيجة المقارنة اتسجّلت للأسبوع ده.',
  pending: 'النتيجة اتسجّلت على الجهاز، ولسه بتتبعت للسيرفر.',
  failed: 'نتيجة المقارنة ما اتسجلتش. اختار الملف تاني.',
}
const WAITING =
  'النتيجة لسه ما اتسجلتش: بنتأكد من السيرفر إن بيانات الجهاز ده كاملة. خليك في الصفحة والنت شغّال.'
const INCOMPLETE =
  'النتيجة مش هتتسجّل، لأن بيانات الجهاز ده مش كاملة. اقفل البرنامج وافتحه تاني. ولو فيه مستندات مش مقروءة، راجعها في «المستندات اللي ما اتبعتتش».'
const OLD_RULES =
  'النتيجة مش هتتسجّل دلوقتي، لأن قواعد السيرفر قديمة. انشر نسخة البرنامج الجديدة واختار الملف تاني.'

export interface ComparedFile {
  /** A new object for each file chosen: a file is recorded once. */
  readonly file: object
  readonly report: ParityReport
}

/** What this device lacks will not come by waiting: a document it cannot read, or a stopped listener. */
function useIncomplete(): boolean {
  const { stale, invalidDocs } = useData()
  return stale || invalidDocs.some((d) => d.collection === 'entries')
}

/**
 * Records a comparison once, when the server holds the very ledger that was compared: another
 * device's document this one has not heard of, or one still waiting here, would make it untrue.
 */
function useRecorded(compared: ComparedFile | null): Saving | null {
  const { movements, stored, serverConfirmed } = useData()
  const broken = useIncomplete()
  const { confirmed } = useParityWeeks()
  const online = useOnline()
  const [state, setState] = useState<{ file: object; saving: Saving } | null>(null)
  const taken = useRef<object | null>(null)
  const { entries } = stored
  useEffect(() => {
    if (!compared || broken || !online || !serverConfirmed || !confirmed) return
    const { file, report } = compared
    if (taken.current === file) return
    let over = false
    const record = async (): Promise<void> => {
      const current = await isServerLedger(entries.map((e) => e.id))
      // Not the same: the missing documents are on their way here, and this runs again with them.
      if (over || !current || taken.current === file) return
      taken.current = file
      // A file chosen meanwhile has a result of its own.
      const tell = (saving: Saving): void => {
        if (taken.current === file) setState({ file, saving })
      }
      const write = saveParityWeek(parityWeek(report, movements, cairoToday()))
      tell(await settleQuickly(write))
      write.then(
        () => tell('saved'),
        () => tell('failed'),
      )
    }
    // The network went: tried again when it is back.
    record().catch(() => undefined)
    return () => {
      over = true
    }
  }, [compared, broken, online, serverConfirmed, confirmed, movements, entries])
  return compared && state?.file === compared.file ? state.saving : null
}

function stateText(state: WeekState, week: ParityWeek): string {
  if (state === 'counted') return 'مطابق'
  if (state === 'idle') return 'مطابق، بس من غير حركة جديدة'
  if (state === 'soon') return 'مطابق، بس قريب من اللي قبله'
  return `فرق في ${countOf(week.total - week.matched, 'item')}`
}

/** How near the store is to letting the workbook go, and the weeks behind that. */
export function ExcelRetirement({ compared }: { readonly compared: ComparedFile | null }) {
  const { parityWeeks, loaded, denied } = useParityWeeks()
  const saving = useRecorded(compared)
  const broken = useIncomplete()
  const { weeks, count, ready, matchedOn, comparedThisWeek } = retirement(
    parityWeeks,
    cairoToday(new Date(useNow())),
  )
  const note = denied
    ? OLD_RULES
    : saving
      ? NOTES[saving]
      : compared
        ? broken
          ? INCOMPLETE
          : WAITING
        : null
  return (
    <section className={styles.panel} aria-labelledby="retire-title" data-testid="retirement">
      <h2 id="retire-title" className={styles.title}>
        الاستغناء عن الإكسيل
      </h2>
      {loaded ? (
        <>
          <p className={styles.count}>
            <b>
              {Math.min(count, WEEKS_TO_RETIRE)} من {WEEKS_TO_RETIRE}
            </b>{' '}
            أسابيع مطابقة
          </p>
          <progress
            className={styles.bar}
            max={WEEKS_TO_RETIRE}
            value={Math.min(count, WEEKS_TO_RETIRE)}
            aria-label="الأسابيع المطابقة"
          />
          <p className={ready ? styles.ready : styles.note}>
            {ready
              ? comparedThisWeek
                ? 'الأرصدة مطابقة بقالها كفاية. تقدر تبطّل تكتب في الإكسيل، واحتفظ بآخر نسخة منه.'
                : `الأرصدة كانت مطابقة لحد ${formatDay(matchedOn ?? '')}. لو لسه بتكتب في الإكسيل، قارن مرة أخيرة قبل ما تبطّل.`
              : `قارن الملف مرة كل أسبوع. لما ${WEEKS_TO_RETIRE} أسابيع فيها حركة يطلعوا مطابقين، تقدر تبطّل تكتب مرتين. أي فرق بيرجّع العدّ من الأول.`}
          </p>
          {!ready && !comparedThisWeek ? (
            <p className={styles.due}>لسه ما قارنتش الأسبوع ده.</p>
          ) : null}
        </>
      ) : null}
      {note ? (
        <p
          className={denied || saving === 'failed' ? styles.due : styles.note}
          role="status"
          data-testid="parity-saved"
        >
          {note}
        </p>
      ) : null}
      {weeks.length > 0 ? (
        <ul className={styles.weeks} aria-label="المقارنات الأسبوعية">
          {weeks.slice(0, SHOWN_WEEKS).map(({ week, state }) => (
            <li key={week.id} className={styles.week}>
              <span>
                <Bdi>{formatDay(week.day)}</Bdi>
              </span>
              <span className={styles[state]}>{stateText(state, week)}</span>
              <Bdi>
                {week.matched} / {week.total}
              </Bdi>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
