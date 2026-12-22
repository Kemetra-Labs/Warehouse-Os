import { expect, test, type Page } from '@playwright/test'
import {
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  type SeedItem,
} from './emulatorApi'
import { addRequest, approveIssue, fillBatchHeader } from './flows'

/**
 * A batch longer than the screen and longer than one sheet of paper: a tap right after typing
 * must reach the button under the finger, and the print must not end on an empty page.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'
const LINES = 14
const RUN = Date.now()
const PREFIX = Array.from({ length: 3 }, (_, i) =>
  String.fromCharCode(65 + (Math.floor(RUN / 26 ** i) % 26)),
).join('')
const code = (n: number): string => `${PREFIX}-8${String(n).padStart(2, '0')}`

const ITEMS: readonly SeedItem[] = Array.from({ length: LINES }, (_, i) => ({
  code: code(i),
  page: 1_000 + ((Math.floor(RUN / 1000) + i) % 8_000),
  nameAr: `شريحة تشريحية طويلة الاسم جدا لأسفل عظمة الفخذ من الناحية الوحشية خمس فتحات يمين مع مسامير التثبيت الخاصة بها ${i}`,
  priceMinor: 210_000,
}))

/** Pages the browser would print now, keeping only the first `rows` lines of the permit. */
async function printedPages(page: Page, rows: number, bare: boolean): Promise<number> {
  await page.evaluate(
    ([keep, noPadding]) => {
      const paper = document.querySelector<HTMLElement>('[data-testid="permit-paper"]')
      if (!paper) throw new Error('no permit on the page')
      paper.querySelectorAll<HTMLElement>('tbody:first-of-type tr').forEach((tr, i) => {
        tr.style.display = i < keep ? '' : 'none'
      })
      paper.parentElement?.style.setProperty('padding', noPadding ? '0' : '')
    },
    [rows, bare] as const,
  )
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  return pdf.match(/\/Type\s*\/Page\b/g)?.length ?? 0
}

test('a long batch: taps land after typing, and it prints without an empty page', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(180_000)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, ITEMS)
  await seedStock(
    request,
    ITEMS.map((i) => ({
      id: `seed-${i.code}`,
      itemCode: i.code,
      qty: 9,
      batchNo: 'LONG-1',
      expiry: '2031-03',
      priceMinor: i.priceMinor,
    })),
  )
  await signInAsOwner(page, OWNER_UID)
  await page.getByRole('link', { name: 'صرف لمندوب' }).click()
  await fillBatchHeader(page, 'مندوب الدفعة الطويلة')

  // The arrow keys walk the matches, and the marked one stays in view.
  const box = page.getByRole('search').getByRole('combobox')
  await box.fill('تشريحية طويلة')
  for (let i = 0; i < 6; i += 1) await box.press('ArrowDown')
  await expect(page.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 })
  await box.press('Escape')

  for (const item of ITEMS) await addRequest(page, item.code, 2)

  const card = (n: number) => page.getByTestId('issue-item').filter({ hasText: code(n) })
  const qty = (n: number) => card(n).getByLabel(/الكمية المطلوبة/)
  await qty(9).fill('3')
  // Item 6 at the very top, where the bar was before the typing.
  await card(6).evaluate((el) =>
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 40),
  )
  await card(6).getByRole('button', { name: /^زوّد/ }).tap()
  await expect(qty(6)).toHaveValue('3')
  await expect(qty(9)).toHaveValue('3')

  await approveIssue(page)
  await expect(page.getByTestId('permit-paper')).toBeAttached()
  for (let rows = 8; rows <= LINES; rows += 1) {
    expect
      .soft(await printedPages(page, rows, false), `${rows} lines`)
      .toBe(await printedPages(page, rows, true))
  }
})
