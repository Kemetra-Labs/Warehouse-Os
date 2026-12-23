import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cairoToday } from '../../../src/domain/dates'
import DayEnd from '../../../src/ui/screens/reports/DayEnd'
import { flush } from '../../helpers/dom'
import { issueDoc, item, mov, receiptDoc, ts } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => mocks.data }))

let host: HTMLDivElement
let root: Root
const source = { kind: 'receipt' as const, id: 'r1' }
const postedAt = ts(Date.UTC(2026, 9, 12, 9))

beforeEach(() => {
  mocks.data = {
    items: [item('SCR-01', { size: '3.5' })],
    receipts: [receiptDoc()],
    issueBatches: [issueDoc()],
    counts: [],
    movements: [
      mov({ id: 'r1-L1', qty: 8, docNumber: '77', supplier: 'شركة الأمل', source, postedAt }),
      mov({ id: 'a1', type: 'تسوية', qty: 2, reason: 'لقيناهم', postedAt }),
    ],
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(query: string): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/?${query}`]}>
        <DayEnd />
      </MemoryRouter>,
    ),
  )
  await flush()
}
const cells = (row: Element | null | undefined): (string | null)[] =>
  [...(row?.querySelectorAll('td') ?? [])].map((td) => td.textContent)

it('lists the day in tables, signs settlements, and leaves a place to sign', async () => {
  await mount('day=2026-10-12')
  const tables = [...host.querySelectorAll('table')]
  expect(tables.map((t) => t.getAttribute('aria-label'))).toEqual(['اللي دخل', 'التسويات والجرد'])
  expect(cells(tables[0]?.querySelector('tbody tr'))).toEqual([
    '1',
    'إذن 77',
    'شركة الأمل',
    'SCR-01',
    'صنف SCR-01 · 3.5',
    '8',
    '1,004.00',
    '10',
  ])
  expect(cells(tables[1]?.querySelector('tfoot tr'))[0]).toBe('+2')
  // Nobody is named on a settlement, so there is no empty column for it.
  expect(tables[1]?.querySelectorAll('thead th')).toHaveLength(7)
  expect(host.querySelector('footer')?.textContent).toContain('أمين المخزن')
  expect(host.querySelector('footer')?.textContent).toMatch(/الساعة \d\d:\d\d/)
  expect(host.textContent).not.toContain('مش نهائية')
})

it('is not final while a delivery of the day is posted twice', async () => {
  mocks.data = { ...mocks.data, receipts: [receiptDoc(), receiptDoc({ id: 'r2' })] }
  await mount('day=2026-10-12')
  expect(host.textContent).toContain('الورقة مش نهائية')
  await act(async () => root.render(null))
  await mount('day=2026-10-11')
  expect(host.textContent).not.toContain('الورقة مش نهائية')
})

it('has nothing to print on a quiet day, and says when the date typed is not used', async () => {
  await mount('day=0026-10-12')
  expect(host.querySelector('button')?.disabled).toBe(true)
  expect(host.querySelector('label small')?.textContent).toContain('التاريخ مش مظبوط')
  expect(host.textContent).toContain('مفيش كميات محسوبة بتاريخ اليوم ده')
})

it('reminds of the documents still open for the day, on the screen only', async () => {
  const line = { itemCode: 'SCR-01', countedQty: 1, countedAtMs: Date.UTC(2026, 9, 12, 9) }
  mocks.data = {
    ...mocks.data,
    receipts: [receiptDoc({ status: 'draft' })],
    // Started on the 10th and last counted on the 12th: it will be posted as of the 12th.
    counts: [{ status: 'draft', businessDate: '2026-10-10', scope: '', lines: [line] }],
  }
  await mount('day=2026-10-12')
  const open = [...host.querySelectorAll('p')].find((p) => p.textContent?.includes('مفتوحة'))
  expect(open?.textContent).toContain('(2)')
  expect(open?.className).not.toContain('keep')
  for (const day of ['2026-10-10', cairoToday()]) {
    await act(async () => root.render(null))
    await mount(`day=${day}`)
    expect(host.textContent).not.toContain('مفتوحة')
  }
})

const paragraph = (text: string): HTMLElement | undefined =>
  [...host.querySelectorAll('p')].find((p) => p.textContent?.includes(text))

it('prints what limits the sheet: late, back-dated and cancelled documents', async () => {
  const receipt = (id: string, day: number, at: number) =>
    mov({
      id: `${id}-L1`,
      docNumber: id,
      businessDate: `2026-10-${day}`,
      source: { kind: 'receipt', id },
      postedAt: ts(Date.UTC(2026, 9, at, 9)),
    })
  const cancel = (of: ReturnType<typeof mov>) =>
    mov({
      ...of,
      id: `rev-${of.id}`,
      type: 'تسوية',
      qty: -of.qty,
      reverses: of.id,
      reason: 'غلط',
      docNumber: null,
      businessDate: '2026-10-12',
      postedAt,
    })
  const [undone, old] = [receipt('undone', 12, 12), receipt('old', 11, 11)]
  const gone = receipt('gone', 12, 12)
  mocks.data = {
    ...mocks.data,
    movements: [
      ...[receipt('late', 12, 14), receipt('back', 10, 12), receipt('older', 10, 15)],
      ...[undone, cancel(undone), old, cancel(old)],
      ...[gone, { ...cancel(gone), businessDate: '2026-10-13' }],
    ],
  }
  await mount('day=2026-10-12')
  const told = {
    'بعد ما اليوم خلص': 'إذن late',
    'داخل في الأرصدة': 'إذن back (بتاريخ 10/10/2026)',
    'فغيّر أرصدة': 'إذن older (بتاريخ 10/10/2026)',
    'فمش محسوب:': 'إذن undone',
    'الورقة بتاريخ المستند': '',
  }
  for (const [text, document] of Object.entries(told)) {
    expect(paragraph(text)?.textContent).toContain(document)
    expect(paragraph(text)?.className).toContain('keep')
  }
  const table = (name: string) => host.querySelector(`table[aria-label="${name}"]`)?.textContent
  expect(table('إلغاء مستندات من أيام تانية')).toContain(
    'إذن old · بتاريخ 11/10/2026 · سبب الإلغاء: غلط',
  )
  expect(table('اللي دخل')).toContain('إذن gone · اتلغى يوم 13/10/2026')
  expect(host.querySelector('dl')?.className).toContain('keep')
  expect(host.querySelector('dl')?.textContent).toContain('إلغاءات-5')
})
