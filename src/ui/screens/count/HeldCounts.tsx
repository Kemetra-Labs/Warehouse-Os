import { useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router'
import { useData } from '../../../data/DataProvider'
import { getHeldCounts, type HeldCounts as Held } from '../../../data/heldCounts'
import { saveHeldCount } from '../../../data/repos/counts'
import { countedLines, scopeLabel, type CountDraft } from '../../../domain/count'
import { cairoToday } from '../../../domain/dates'
import type { CountRow } from '../../../domain/entry'
import { Button } from '../../components/Button'
import styles from './Count.module.css'

/**
 * What this device counted and is in no count, by count: missing from one that was posted without
 * it, or never saved to one that is gone. (What was saved to a deleted count was deleted with it.)
 */
export function lostCounts(held: Held, counts: readonly CountRow[]): [string, CountDraft][] {
  const rows = new Map(counts.map((c) => [c.id, c]))
  return Object.entries(held).flatMap(([id, draft]): [string, CountDraft][] => {
    const row = rows.get(id)
    if (row?.status === 'draft') return [] // still open: its own screen writes them
    const known = row
      ? new Map(row.lines.map((l) => [l.itemCode, l.countedAtMs]))
      : new Map(Object.entries(draft.saved))
    const lines = countedLines(draft.lines).filter(
      (l) => l.countedAtMs > (known.get(l.itemCode) ?? -1),
    )
    return lines.length === 0 ? [] : [[id, { ...draft, lines }]]
  })
}

/** Offers what was counted here and refused by the server; of one count, or of all of them. */
export function HeldCounts({ only }: { readonly only?: string }) {
  const { counts, issueBatchesLoaded } = useData()
  const navigate = useNavigate()
  const store = getHeldCounts()
  const held = useSyncExternalStore(store.subscribe, store.getState)
  if (!issueBatchesLoaded) return null
  const lost = lostCounts(held, counts).filter(([id]) => only === undefined || id === only)

  const restart = (id: string, draft: CountDraft): void => {
    const next = crypto.randomUUID()
    saveHeldCount(next, { ...draft, businessDate: cairoToday() })
    store.discard(id)
    void navigate(`/count/${next}?${new URLSearchParams({ scope: draft.scope })}`)
  }

  return lost.map(([id, draft]) => (
    <div key={id} className={styles.held} role="alert" data-testid="held-count">
      <p>
        <b>{draft.lines.length}</b> صنف اتعدّوا على الجهاز ده ({scopeLabel(draft.scope)}) وما دخلوش
        الجرد: اتعتمد أو اتمسح من جهاز تاني، أو السيرفر ما قبلوش. العدد محفوظ هنا.
      </p>
      <Button onClick={() => restart(id, draft)}>ابدأ جرد جديد بيهم</Button>
      <Button onClick={() => store.discard(id)}>مش محتاجهم</Button>
    </div>
  ))
}
