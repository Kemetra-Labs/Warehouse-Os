import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { z } from 'zod'
import { readKeptForm } from '../../../src/data/keptForms'
import { useKeptForm, type KeptFormState } from '../../../src/ui/useKeptForm'

const schema = z.object({ note: z.string(), day: z.string() })
type Form = z.infer<typeof schema>

/** One tab with the form open. */
function openTab() {
  const root: Root = createRoot(document.createElement('div'))
  const tab = { kept: null as unknown as KeptFormState<Form>, show, close }
  function Probe({ today }: { today: string }) {
    tab.kept = useKeptForm<Form>({
      formKey: 'k',
      schema,
      today,
      fresh: () => ({ note: '', day: today }),
      reopen: (f, day) => (f.day === day ? { ...f, day: today } : f),
    })
    return null
  }
  function show(today: string) {
    act(() => root.render(<Probe today={today} />))
    return tab
  }
  function close() {
    act(() => root.unmount())
  }
  return tab
}
const type = (tab: ReturnType<typeof openTab>, note: string) =>
  act(() => tab.kept.change((f) => ({ ...f, note })))
const stored = () => readKeptForm('k', schema)

beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())

it('leaves what another tab has kept when this one saves or is wiped', () => {
  const a = openTab().show('2026-10-12')
  type(a, 'a')
  const b = openTab().show('2026-10-12')
  type(b, 'b')
  act(() => a.kept.saved())
  expect(stored()?.form.note).toBe('b')
  act(() => b.kept.wipe())
  expect(stored()).toBeNull()
  a.close()
  b.close()
})

it('drops on saving what a second tab only opened, so that it is not offered again', () => {
  const a = openTab().show('2026-10-12')
  type(a, 'a')
  const b = openTab().show('2026-10-12')
  expect(b.kept.notice).toBe('kept')
  act(() => a.kept.saved())
  expect(stored()).toBeNull()
  a.close()
  b.close()
})

it('brings a wiped form back with the day it was opened, so that its date still moves on', () => {
  const a = openTab().show('2026-10-12')
  type(a, 'a')
  a.show('2026-10-13')
  act(() => a.kept.wipe())
  expect(stored()).toBeNull()
  act(() => a.kept.undoWipe())
  expect(stored()).toEqual({ form: { note: 'a', day: '2026-10-12' }, day: '2026-10-12' })
  a.close()
  const later = openTab().show('2026-10-13')
  expect(later.kept.form).toEqual({ note: 'a', day: '2026-10-13' })
  later.close()
})
