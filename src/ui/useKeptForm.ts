import { useCallback, useEffect, useRef, useState } from 'react'
import type { z } from 'zod'
import { dropForm, formText, keepForm, keptText, readKeptForm } from '../data/keptForms'

export interface KeptFormOptions<T> {
  /** Which form this is; null keeps nothing. It does not change while the form is open. */
  readonly formKey: string | null
  readonly schema: z.ZodType<T>
  readonly fresh: () => T
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
  /** Puts right what changed in between: `day` is when the form was opened, its first date. */
  readonly reopen?: (form: T, day: string) => T
}

export interface KeptFormState<T> {
  readonly form: T
  readonly change: (next: (form: T) => T) => void
  /** `kept`: what is shown was typed before. `wiped`: it was just cleared, and can come back. */
  readonly notice: 'kept' | 'wiped' | null
  readonly wipe: () => void
  readonly undoWipe: () => void
  /** It was saved: nothing of it is kept any more, and what is typed next is a new form. */
  readonly saved: (next?: T) => void
  /** Another form is shown in the same place: a key for fields that hold text of their own. */
  readonly epoch: number
}

interface Held<T> {
  readonly form: T
  /** The form as it opened, before anything was typed. */
  readonly untouched: string
  readonly notice: 'kept' | 'wiped' | null
  readonly wiped: Pick<Held<T>, 'form' | 'openedOn'> | null
  readonly epoch: number
  /** The day the form was opened, which a date nobody typed still holds. */
  readonly openedOn: string
}

/** Forms with something typed that is not saved: the offer to reload waits for all of them. */
let unsaved = 0
function holdReload(): () => void {
  unsaved += 1
  document.documentElement.dataset.unsaved = 'true'
  return () => {
    unsaved -= 1
    if (unsaved === 0) delete document.documentElement.dataset.unsaved
  }
}

/** The state of a form that is kept on the device while it is typed, and comes back as it was. */
export function useKeptForm<T>(options: KeptFormOptions<T>): KeptFormState<T> {
  const { formKey, schema, fresh, today, reopen } = options
  const [held, setHeld] = useState<Held<T>>(() => {
    const kept = formKey === null ? null : readKeptForm(formKey, schema)
    const empty = fresh()
    return {
      form: kept ? (reopen?.(kept.form, kept.day) ?? kept.form) : empty,
      untouched: formText(empty),
      notice: kept ? 'kept' : null,
      wiped: null,
      openedOn: today,
      epoch: 0,
    }
  })
  const dirty = formText(held.form) !== held.untouched
  /** The kept copy as this screen found or wrote it: another tab's is not ours to drop. */
  const [found] = useState(() => (formKey === null ? null : keptText(formKey)))
  const mine = useRef(found)
  const [opened] = useState(held.form)
  /** As it came back, with nothing typed since: the copy stays with whoever wrote it. */
  const asFound = held.notice === 'kept' && held.epoch === 0 && held.form === opened
  /** Once saved, the last render of the form must not keep it again. */
  const done = useRef(false)

  useEffect(() => {
    if (formKey === null || done.current) return
    if (asFound) return
    if (dirty) {
      // A copy that could not be written over is still the one to drop.
      mine.current = keepForm(formKey, { form: held.form, day: held.openedOn }) ?? mine.current
    } else dropForm(formKey, mine.current)
  }, [formKey, held.form, held.openedOn, dirty, asFound])

  useEffect(() => (dirty ? holdReload() : undefined), [dirty])

  const change = useCallback((next: (form: T) => T): void => {
    done.current = false
    setHeld((h) => ({
      ...h,
      form: next(h.form),
      wiped: null,
      notice: h.notice === 'wiped' ? null : h.notice,
    }))
  }, [])

  const restart = (form: T, notice: Held<T>['notice'], wiped: Held<T>['wiped']): void =>
    setHeld((h) => ({
      form,
      untouched: formText(form),
      notice,
      wiped,
      openedOn: today,
      epoch: h.epoch + 1,
    }))

  return {
    form: held.form,
    change,
    notice: held.notice,
    wipe: () => restart(fresh(), 'wiped', { form: held.form, openedOn: held.openedOn }),
    undoWipe: () => {
      const { wiped } = held
      if (wiped === null) return
      setHeld((h) => ({ ...h, ...wiped, wiped: null, notice: 'kept', epoch: h.epoch + 1 }))
    },
    saved: (next) => {
      done.current = true
      if (formKey !== null) dropForm(formKey, mine.current)
      if (next !== undefined) return restart(next, null, null)
      // Nothing waits any more, though the screen may go on showing what was saved.
      setHeld((h) => ({ ...h, untouched: formText(h.form), notice: null }))
    },
    epoch: held.epoch,
  }
}
