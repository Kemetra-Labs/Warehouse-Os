import { createContext, useContext } from 'react'
import { useOnline } from '../../../app/useOnline'
import { useData } from '../../../data/DataProvider'
import { useLive } from '../../../data/live'
import { isOpenEntry } from '../../../data/outbox'
import { syncStore, useSyncState } from '../../../data/sync'
import { useOutboxEntries } from '../../../data/useOutboxEntries'
import { isTraining } from '../../../training/mode'

/** Why the numbers may not be the last ones: said above the print button, and small on the paper. */
export interface ReportDoubt {
  readonly screen: string
  readonly paper: string
}

const BEHIND: ReportDoubt = {
  screen:
    'الأرقام دي من اللي على الجهاز، ومش متأكدين إنها آخر حاجة على السيرفر. لو هتطبع للتوقيع، استنى النت يرجع الأول.',
  paper: 'اتطبع والجهاز مش متصل بالسيرفر، والأرقام ممكن تكون ناقصة',
}
const WAITING: ReportDoubt = {
  screen:
    'فيه مستندات أو تعديلات على الجهاز ده لسه ما وصلتش للسيرفر، وممكن حاجة منها تترفض. لو هتطبع للتوقيع، استنى لما تتبعت.',
  paper: 'اتطبع قبل ما كل المستندات توصل للسيرفر',
}
const REFUSED: ReportDoubt = {
  screen:
    'فيه مستند ما اتبعتش وواقف على الجهاز ده، ومش هيتبعت لوحده. لو هتطبع للتوقيع، راجعه الأول من شاشة «المستندات اللي ما اتبعتتش».',
  paper: WAITING.paper,
}
const UNREAD: ReportDoubt = {
  screen:
    'مش قادرين نعرف لو فيه مستندات على الجهاز ده لسه ما اتبعتتش. لو هتطبع للتوقيع، اقفل البرنامج وافتحه تاني الأول.',
  paper: 'اتطبع من غير ما نتأكد إن كل المستندات وصلت للسيرفر',
}

const Doubt = createContext<ReportDoubt | null>(null)
export const ReportDoubtProvider = Doubt.Provider
export const useReportDoubt = (): ReportDoubt | null => useContext(Doubt)

/** What a report that is signed cannot be sure of now; null when the server has all of it. */
export function useDoubtNow(): ReportDoubt | null {
  const { outbox, serverConfirmed, stale } = useData()
  const { entries, unread } = useOutboxEntries(outbox)
  const online = useOnline()
  const live = useLive()
  // An item's edit waits outside the outbox, and the reports already show it.
  useSyncState()
  // Training has no server to be behind.
  if (isTraining()) return null
  if (!serverConfirmed || stale || !online || !live) return BEHIND
  if (unread) return UNREAD
  if (entries.some((e) => e.status === 'failed')) return REFUSED
  return entries.some(isOpenEntry) || syncStore.pendingCount() > 0 ? WAITING : null
}
