import { expect, test } from '@playwright/test'
import {
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
  type SeedItem,
} from './emulatorApi'
import { fillBatchHeader, startReceipt } from './flows'

/**
 * Items that share a name are chosen by their size, and what is removed by mistake comes back.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'
const RUN = Math.floor(Date.now() / 1000)
const letter = (i: number): string => String.fromCharCode(65 + (Math.floor(RUN / 26 ** i) % 26))
const PREFIX = `U${letter(1)}${letter(0)}`
/** One word no other test's items hold. */
const WORD = `تراجع${RUN}`
const SIZES = ['3.5x20', '3.5x30', '4.5x40']

const ITEMS: readonly SeedItem[] = [
  ...SIZES.map((size, i) => ({
    code: `${PREFIX}-0${i + 1}`,
    page: 900 + i,
    nameAr: `مسمار ${WORD}`,
    priceMinor: 500,
    size,
  })),
  ...Array.from({ length: 7 }, (_, i) => ({
    code: `${PREFIX}-1${i}`,
    page: 910 + i,
    nameAr: `شريحة ${WORD} رقم ${i + 1}`,
    priceMinor: 500,
  })),
]

test.beforeEach(async ({ page, request }) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, ITEMS)
  await signInAsOwner(page, OWNER_UID)
})

test('issuing: sizes of one name, all the results, and undo', async ({ page }) => {
  await page.getByRole('link', { name: 'صرف لمندوب' }).click()
  await fillBatchHeader(page, 'مندوب التراجع')
  const search = page.getByRole('search').getByRole('combobox')

  await search.fill(WORD)
  await expect(page.getByRole('option')).toHaveCount(8) // three sizes and five of the seven names
  await page.getByRole('button', { name: 'اعرض الكل (10)' }).click()
  await expect(page.getByRole('option')).toHaveCount(10)

  await search.fill(`مسمار ${WORD}`)
  await page.getByRole('group').getByRole('option', { name: '3.5x30' }).click()
  const item = page.getByTestId('issue-item')
  await expect(item).toContainText('3.5x30')

  await item.getByRole('button', { name: 'زوّد واحد' }).click()
  await expect(item.getByRole('textbox')).toHaveValue('2')
  await item.locator('button[aria-expanded]').click()
  await item.getByRole('button', { name: 'امسح الصنف من الدفعة' }).click()
  await expect(item).toHaveCount(0)
  await page.getByTestId('undo').getByRole('button', { name: 'تراجع' }).click()
  await expect(item.getByRole('textbox')).toHaveValue('2')
  await expect(page.getByTestId('undo')).toHaveCount(0)
})

test('receiving: the open line comes back with what was typed', async ({ page }) => {
  await startReceipt(page, `UNDO-${RUN}`)
  const search = page.getByRole('search').getByRole('combobox')
  await search.fill(`مسمار ${WORD}`)
  await page.getByRole('option', { name: '4.5x40' }).click()
  const card = page.getByTestId('pending-line')
  await card.locator('[data-field="invoiced"] input').fill('7')
  await card.getByRole('button', { name: 'امسح السطر' }).click()
  await expect(card).toHaveCount(0)
  await page.getByTestId('undo').getByRole('button', { name: 'تراجع' }).click()
  await expect(card.locator('[data-field="invoiced"] input')).toHaveValue('7')

  // Another line was opened: the offer ends, or the same goods could be counted twice.
  await card.getByRole('button', { name: 'امسح السطر' }).click()
  await search.fill(`مسمار ${WORD}`)
  await page.getByRole('option', { name: '4.5x40' }).click()
  await expect(card).toBeVisible()
  await expect(page.getByTestId('undo')).toHaveCount(0)

  // Left alone, the offer goes away by itself.
  await card.getByRole('button', { name: 'امسح السطر' }).click()
  await expect(page.getByTestId('undo')).toBeVisible()
  await expect(page.getByTestId('undo')).toHaveCount(0, { timeout: 9_000 })
})
