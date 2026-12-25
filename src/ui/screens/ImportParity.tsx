import { Link } from 'react-router'
import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { toMillis } from '../../data/convert'
import { useData } from '../../data/DataProvider'
import { getDeviceId } from '../../data/deviceId'
import { clashesAmong } from '../../data/itemEdits'
import { createImportStore } from '../../data/repos/importStore'
import { updateItems, type ItemEdit } from '../../data/repos/items'
import { settleQuickly } from '../../data/settle'
import { lastPurchases } from '../../domain/entry'
import { pageClashes, pickedPatch, workbookDiffs, type Picks } from '../../domain/itemDiffs'
import { AlreadyImportedError, runImport, type ImportProgress } from '../../data/importWriter'
import { ImportError } from '../../excel/errors'
import { importWorkbook } from '../../excel/importWorkbook'
import { computeParity, type ParityReport } from '../../excel/parity'
import type { ImportResult } from '../../excel/types'
import { countOf } from '../../domain/arabicCount'
import { Button } from '../components/Button'
import { STALLED, useStalled } from '../useStalled'
import { AuthorityImport } from './AuthorityImport'
import { alreadyImportedMessage } from './importView'
import { ExcelRetirement, type ComparedFile } from './ExcelRetirement'
import { ParityResult } from './ParityResult'
import { WorkbookDiffs } from './WorkbookDiffs'
import styles from './ImportParity.module.css'
import { usePageBar } from '../components/PageBar'

type Stage =
  | { readonly kind: 'idle' }
  | { readonly kind: 'reading' }
  | { readonly kind: 'ready'; readonly fileName: string; readonly result: ImportResult }
  | { readonly kind: 'writing'; readonly progress: ImportProgress | null }
  | { readonly kind: 'done' }

function openingTotal(result: ImportResult): number {
  return Object.values(result.openingBalances).reduce((sum, n) => sum + n, 0)
}

const NO_PICKS: Picks = new Set()
const PICKS_REFUSED = 'اختياراتك من الملف ما اتسجلتش. راجعها وسجّلها تاني.'
const GENERIC_ERROR = 'حصلت مشكلة غير متوقعة. جرّب تاني.'

function messageOf(err: unknown): string {
  if (err instanceof AlreadyImportedError) return alreadyImportedMessage(err.importedAtMs)
  if (err instanceof Error && (err instanceof ImportError || err.name === 'ImportWriteError')) {
    return err.message
  }
  return GENERIC_ERROR
}

/** Import the workbook once (FR-004) and prove parity with its cached balances (FR-003). */
export default function ImportParity() {
  usePageBar('استيراد ملف الإكسيل')
  const { state } = useAuth()
  const { items, movements, settings, stored } = useData()
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [picks, setPicks] = useState<Picks>(NO_PICKS)
  const [saved, setSaved] = useState<string | null>(null)
  const fileName = useRef('')

  const imported = settings.workbookImport
  const importedAtMs = imported ? toMillis(imported.importedAt) : 0
  const result = stage.kind === 'ready' ? stage.result : null

  const report = useMemo((): { report: ParityReport; source: string } | null => {
    if (!result) return null
    const remappedCount = result.remappedRows.length
    // Already imported: compare the live Firestore data, which is the real proof.
    if (imported) {
      const live = computeParity({ items, movements, cached: result.cached, remappedCount })
      return { report: live, source: 'مقارنة بالبيانات المحفوظة في التطبيق' }
    }
    const preview = computeParity({
      items: result.items,
      movements: result.movements,
      cached: result.cached,
      remappedCount,
    })
    return { report: preview, source: 'معاينة قبل الحفظ' }
  }, [result, imported, items, movements])

  const compared = useMemo(
    (): ComparedFile | null =>
      imported && result && report ? { file: result, report: report.report } : null,
    [imported, result, report],
  )

  const diffs = useMemo(
    () => (result ? workbookDiffs(result.items, items, result.blanks) : []),
    [result, items],
  )
  const blocked = pageClashes(diffs, picks, items).length > 0

  /** The picked values, over the stored items they were shown against. */
  const pickedEdits = (): ItemEdit[] => {
    const byCode = new Map(stored.items.map((i) => [i.code, i]))
    const bought = lastPurchases(movements)
    return diffs.flatMap((d) => {
      const base = byCode.get(d.item.code)
      const patch = pickedPatch(d, picks)
      if (!base || Object.keys(patch).length === 0) return []
      return [{ base, patch, over: bought.get(base.code)?.receiptId ?? null }]
    })
  }

  const savePicks = async (edits: readonly ItemEdit[]): Promise<boolean> => {
    const outcome = await settleQuickly(updateItems(edits))
    if (outcome === 'failed') {
      setError(PICKS_REFUSED)
      return false
    }
    // Only what was saved: another value may have been picked meanwhile.
    setPicks((now) => new Set([...now].filter((key) => !picks.has(key))))
    if (edits.length > 0) {
      const what = countOf(edits.length, 'item')
      const clashes = clashesAmong(edits.map((e) => e.base.code))
      setSaved(
        clashes > 0
          ? `اختيارك اتسجّل، بس فيه أصناف الجهاز التاني غيّرها في نفس الوقت (${clashes}). افتح الرئيسية واختار.`
          : outcome === 'pending'
            ? `اتعدّل ${what} على الجهاز، والتعديل لسه بيتبعت للسيرفر.`
            : `اتعدّل ${what} من الملف.`,
      )
    }
    return true
  }

  const onFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setAccepted(false)
    setPicks(NO_PICKS)
    setSaved(null)
    setStage({ kind: 'reading' })
    try {
      fileName.current = file.name
      setStage({
        kind: 'ready',
        fileName: file.name,
        result: importWorkbook(await file.arrayBuffer()),
      })
    } catch (err) {
      setError(messageOf(err))
      setStage({ kind: 'idle' })
    }
  }

  /** Items whose balance would start different from the workbook's. An import happens only once. */
  const mismatched = report ? report.report.total - report.report.balanceMatched : 0

  const start = async (): Promise<void> => {
    if (!result || state.status !== 'signedIn') return
    setError(null)
    // Worked out now: the import brings the items it adds, and these are about the ones before it.
    const edits = pickedEdits()
    setStage({ kind: 'writing', progress: null })
    try {
      await runImport({
        store: createImportStore(),
        items: result.items,
        movements: result.movements,
        ctx: { uid: state.user.uid, deviceId: getDeviceId(), fileName: fileName.current },
        onProgress: (progress) => setStage({ kind: 'writing', progress }),
      })
      const ok = await savePicks(edits)
      setStage(ok ? { kind: 'done' } : { kind: 'ready', fileName: fileName.current, result })
    } catch (err) {
      setError(messageOf(err))
      setStage({ kind: 'ready', fileName: fileName.current, result })
    }
  }

  const busy = stage.kind === 'reading' || stage.kind === 'writing'
  const progress = stage.kind === 'writing' ? stage.progress : null
  const stalled = useStalled(stage.kind === 'writing' ? `${progress?.doneOps ?? 'start'}` : null)

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="import-title">
      <h1 data-page-title id="import-title" className={styles.title}>
        استيراد ملف الإكسيل
      </h1>

      {imported && stage.kind !== 'done' ? (
        <p className={styles.refusal} role="status">
          {alreadyImportedMessage(importedAtMs)}. مش هيتكرر الاستيراد. تقدر تختار الملف تاني عشان
          تقارن بس.
        </p>
      ) : (
        <p className={styles.note}>
          اختار ملف المخزن (.xlsx). هتشوف المطابقة الأول، وبعدين تأكد الاستيراد.
        </p>
      )}

      <label
        className={`${styles.pick} ${result ? '' : styles.pickMain} ${busy ? styles.disabled : ''}`}
      >
        {imported ? 'اختار الملف للمقارنة' : 'اختار ملف الإكسيل'}
        <input
          className={styles.file}
          type="file"
          accept=".xlsx"
          disabled={busy}
          onChange={(e) => void onFile(e)}
        />
      </label>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {stage.kind === 'reading' ? <p className={styles.note}>بقرا الملف...</p> : null}

      {result ? (
        <p className={styles.summary}>
          {result.items.length} صنف، {result.movements.length} حركة، {result.gtinCount} باركود
          {result.remappedRows.length > 0
            ? `، و${result.remappedRows.length} حركات اتصحح تاريخها لـ 01/08/2026`
            : ''}
          . مجموع الرصيد الافتتاحي في عمود I (للمرجع فقط، مش بيتستورد): {openingTotal(result)}
        </p>
      ) : null}

      {report ? <ParityResult report={report.report} source={report.source} /> : null}

      {imported && stage.kind !== 'done' ? <ExcelRetirement compared={compared} /> : null}

      <WorkbookDiffs
        diffs={diffs}
        items={items}
        picks={picks}
        disabled={busy}
        onPicks={(next) => {
          setPicks(next)
          setSaved(null)
        }}
        onSave={
          imported
            ? () => {
                setError(null)
                void savePicks(pickedEdits())
              }
            : null
        }
      />
      {saved ? (
        <p className={styles.done} role="status" data-testid="picks-saved">
          {saved}
        </p>
      ) : null}

      {result && result.warnings.length > 0 ? (
        <details className={styles.warnings}>
          <summary>تنبيهات ({result.warnings.length})</summary>
          <ul>
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {progress ? (
        <div className={styles.progress}>
          <progress max={progress.totalOps} value={progress.doneOps} aria-label="تقدم الاستيراد" />
          <span>
            {progress.doneOps} / {progress.totalOps}
          </span>
        </div>
      ) : null}

      {stalled ? (
        <p className={styles.error} role="alert" data-testid="stalled">
          {STALLED}
        </p>
      ) : null}

      {stage.kind === 'done' ? (
        <p className={styles.done} role="status">
          تم الاستيراد. الأرصدة دلوقتي في التطبيق.{' '}
          <Link to="/exports">اعمل نسخة احتياطية قبل ما تبدأ الشغل</Link>
        </p>
      ) : null}

      {result && !imported && stage.kind !== 'done' ? (
        <div className={styles.footer}>
          {mismatched > 0 ? (
            <label className={styles.accept}>
              <input
                type="checkbox"
                checked={accepted}
                disabled={busy}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span>
                راجعت الفروقات في رصيد {mismatched} صنف، وموافق أبدأ برصيد التطبيق. الاستيراد بيتعمل
                مرة واحدة بس.
              </span>
            </label>
          ) : null}
          <Button
            variant="primary"
            size="main"
            disabled={busy || blocked || (mismatched > 0 && !accepted)}
            onClick={() => void start()}
          >
            {stage.kind === 'writing' ? 'بيستورد...' : 'استورد'}
          </Button>
        </div>
      ) : null}

      <AuthorityImport />
    </section>
  )
}
