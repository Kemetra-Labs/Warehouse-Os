import { useEffect, useRef, useState } from 'react'
import { useData } from '../../data/DataProvider'
import { useParityWeeks } from '../../data/ParityWeeksProvider'
import { saveParityWeek } from '../../data/repos/parityWeeks'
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

type Saving = 'saving' | 'saved' | 'pending' | 'failed'

const NOTES: Readonly<Record<Saving, string>> = {
  saving: 'بيسجّل نتيجة المقارنة...',
  saved: 'نتيجة المقارنة اتسجّلت للأسبوع ده.',
  pending: 'النتيجة اتسجّلت على الجهاز، ولسه بتتبعت للسيرفر.',
  failed: 'نتيجة المقارنة ما اتسجلتش. اختار الملف تاني.',
}
const WAITING = 'النتيجة لسه ما اتسجلتش: مستنيين السيرفر يأكد إن بيانات الجهاز كاملة.'
const OLD_RULES =
  'النتيجة مش هتتسجّل دلوقتي، لأن قواعد السيرفر قديمة. انشر نسخة البرنامج الجديدة واختار الملف تاني.'

export interface ComparedFile {
  /** A new object for each file chosen: a file is recorded once. */
  readonly file: object
  readonly report: ParityReport
}

/** Records a comparison once, when the server has confirmed what this device compared. */
function useRecorded(compared: ComparedFile | null): Saving | null {
  const { movements, serverConfirmed } = useData()
  const { confirmed } = useParityWeeks()
  const [state, setState] = useState<{ file: object; saving: Saving } | null>(null)
  const taken = useRef<object | null>(null)
  useEffect(() => {
    if (!compared || !serverConfirmed || !confirmed || taken.current === compared.file) return
    const { file, report } = compared
    taken.current = file
    const week = parityWeek(report, movements, cairoToday())
    void settleQuickly(saveParityWeek(week)).then((saving) => {
      // A file chosen meanwhile has a result of its own.
      if (taken.current === file) setState({ file, saving })
    })
  }, [compared, serverConfirmed, confirmed, movements])
  if (!compared || !serverConfirmed || !confirmed) return null
  return state?.file === compared.file ? state.saving : 'saving'
}

function stateText(state: WeekState, week: ParityWeek): string {
  if (state === 'counted') return 'مطابق'
  if (state === 'idle') return 'مطابق، بس من غير حركة جديدة'
  return `فرق في ${countOf(week.total - week.matched, 'item')}`
}

/** How near the store is to letting the workbook go, and the weeks behind that. */
export function ExcelRetirement({ compared }: { readonly compared: ComparedFile | null }) {
  const { parityWeeks, loaded, denied } = useParityWeeks()
  const saving = useRecorded(compared)
  const { weeks, count, ready, comparedThisWeek } = retirement(
    parityWeeks,
    cairoToday(new Date(useNow())),
  )
  const note = denied ? OLD_RULES : saving ? NOTES[saving] : compared ? WAITING : null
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
              ? 'الأرصدة مطابقة بقالها كفاية. تقدر تبطّل تكتب في الإكسيل، واحتفظ بآخر نسخة منه.'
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
