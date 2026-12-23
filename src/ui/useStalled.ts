import { useEffect, useState } from 'react'

/** A batch on a slow line takes a few seconds; much longer means that nothing is getting through. */
const STALL_MS = 15_000

/**
 * True while a long write stands still. With the network gone Firestore neither fails nor answers a
 * write: it keeps it and sends it when the network is back, so the screen has to say so. (A read or
 * a transaction does fail, and ends the run with its own message.) `step` changes whenever the run
 * moves on, and is null while nothing runs.
 */
export function useStalled(step: string | null): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (step === null) return
    const timer = setTimeout(() => setSlow(true), STALL_MS)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [step])
  return step !== null && slow
}

export const STALLED =
  'النت مقطوع أو بطيء. سيب الشاشة دي مفتوحة لحد ما النت يرجع عشان يكمل. لو وقف أو قفلتها، ابدأ تاني بنفس الملف، ومفيش حاجة هتتكرر.'
