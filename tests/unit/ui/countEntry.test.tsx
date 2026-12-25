import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { ItemRow } from '../../../src/data/deriveLedger'
import { newCountDraft, setCount, type CountDraft } from '../../../src/domain/count'
import type { ScanCode, ScanSource } from '../../../src/scan/types'
import { CountEntry } from '../../../src/ui/screens/count/CountEntry'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { ITEM_A, ITEM_B } from '../../helpers/receiptFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let read: (code: ScanCode) => void = () => undefined
const source: ScanSource = {
  hasCamera: () => Promise.resolve(true),
  start: (_video, onCode) => {
    read = onCode
    return Promise.resolve({ setPaused: () => undefined, stop: () => undefined })
  },
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const rows = [ITEM_A, { ...ITEM_B, size: '3.5x20' }].map(
  (item) => ({ item, balance: 1 }) as unknown as ItemRow,
)

function Harness() {
  const [draft, setDraft] = useState<CountDraft>(() => newCountDraft('', '2025-12-17'))
  return (
    <CountEntry
      draft={draft}
      rows={rows}
      scanSource={source}
      bar={(docked) => <header>{docked}</header>}
      onCount={(code, qty) =>
        setDraft((d) =>
          setCount(d, code, qty, { bookQty: 1, bookMoves: 0, bookSum: 0, priceMinor: 0, nowMs: 1 }),
        )
      }
      onReview={() => undefined}
      onDelete={() => undefined}
    />
  )
}

const card = () => host.querySelector('header [data-testid="last-read"]')
const scan = async (rawValue: string): Promise<void> => {
  await act(async () => read({ rawValue, format: 'ean_13' }))
}

it('shows the item the camera read last, with its size and a count to put right', async () => {
  act(() => root.render(<Harness />))
  expect(host.querySelector('header input[type="search"]')).not.toBeNull()
  click(buttonByText(host, 'عدّ بالكاميرا'))
  await flush()
  expect(card()).toBeNull()
  await scan('6001234567891')
  expect(card()?.textContent).toContain(ITEM_B.nameAr)
  expect(card()?.textContent).toContain('3.5x20')
  expect(card()?.querySelector('input')?.value).toBe('1')

  type(card()!.querySelector('input'), '7')
  const inList = host.querySelector<HTMLInputElement>(
    `[aria-label^="العدد الفعلي: ${ITEM_B.nameAr}"]`,
  )
  expect(inList?.value).toBe('7')

  // A barcode of nothing here (after the moment the camera rests) says so, and the card of the item before it goes.
  await new Promise((done) => setTimeout(done, 300))
  await scan('4006381333931')
  expect(card()).toBeNull()
  expect(host.querySelector('[data-testid="notice"]')?.textContent).toContain('مش لصنف')
  click(buttonByText(host, 'اقفل الكاميرا'))
  expect(host.querySelector('[data-testid="notice"]')).toBeNull()
})

it('does not swap the item under a number being typed on the card', async () => {
  act(() => root.render(<Harness />))
  click(buttonByText(host, 'عدّ بالكاميرا'))
  await flush()
  await scan('6001234567891')
  const field = card()!.querySelector('input')!
  act(() => field.focus())
  type(field, '2')
  await new Promise((done) => setTimeout(done, 300))
  await scan('6001234567890')
  expect(card()?.textContent).toContain(ITEM_B.nameAr)
  const of = (name: string) =>
    host.querySelector<HTMLInputElement>(`[aria-label^="العدد الفعلي: ${name}"]`)?.value
  expect(of(ITEM_A.nameAr)).toBe('')
  expect(of(ITEM_B.nameAr)).toBe('2')
  expect(host.querySelector('[data-testid="notice"]')?.textContent).toContain('خلّص كتابة العدد')
})

it('names the size beside the item, and in the label of its field', () => {
  act(() => root.render(<Harness />))
  const field = host.querySelector(`[aria-label^="العدد الفعلي: ${ITEM_B.nameAr}"]`)!
  expect(field.getAttribute('aria-label')).toContain('3.5x20')
  expect(field.closest('li')?.querySelector('b [data-testid="size"]')?.textContent).toBe('3.5x20')
})

it('starts each search over, and Enter goes to the count of the item found', () => {
  act(() => root.render(<Harness />))
  const search = host.querySelector<HTMLInputElement>('input[type="search"]')!
  const enter = () =>
    act(
      () =>
        void search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
    )
  act(() => search.focus())
  enter()
  expect(document.activeElement).toBe(search)
  type(search, ITEM_B.nameAr)
  enter()
  expect(document.activeElement?.getAttribute('aria-label')).toContain(ITEM_B.nameAr)
  act(() => search.focus())
  expect([search.selectionStart, search.selectionEnd]).toEqual([0, ITEM_B.nameAr.length])

  // A handheld reader's next code must not be typed into a count.
  type(search, '6001234567891')
  enter()
  expect(document.activeElement).toBe(search)
})
