import { createContext, useContext } from 'react'
import { useOnline } from '../../../app/useOnline'
import { useData } from '../../../data/DataProvider'
import { useLive } from '../../../data/live'
import { isOpenEntry } from '../../../data/outbox'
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
    'فيه مستندات على الجهاز ده لسه ما وصلتش للسيرفر، وممكن واحد منها يترفض. لو هتطبع للتوقيع، استنى لما تتبعت.',
  paper: 'اتطبع قبل ما كل المستندات توصل للسيرفر',
}

const Doubt = createContext<ReportDoubt | null>(null)
export const ReportDoubtProvider = Doubt.Provider
export const useReportDoubt = (): ReportDoubt | null => useContext(Doubt)

/** What a report that is signed cannot be sure of now; null when the server has all of it. */
export function useDoubtNow(): ReportDoubt | null {
  const { outbox, serverConfirmed, stale } = useData()
  const { entries } = useOutboxEntries(outbox)
  const online = useOnline()
  const live = useLive()
  // Training has no server to be behind.
  if (isTraining()) return null
  if (!serverConfirmed || stale || !online || !live) return BEHIND
  return entries.some(isOpenEntry) ? WAITING : null
}
