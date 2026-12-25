import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
} from './emulatorApi'

const FIXTURE = resolve(import.meta.dirname, '..', 'fixtures', 'mini-workbook.xlsx')

/**
 * Import and parity, end to end (US1). Importing works once, into a store with no import yet, so
 * the test empties the emulator first. Needs the Firebase emulators: `npm run test:e2e:full`.
 */
test.describe('import the workbook', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test.beforeAll(async ({ request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, 'test-owner')
  })

  test('imports the fixture, shows parity, and refuses a second import', async ({ page }) => {
    await signInAsOwner(page, 'test-owner')
    await page.goto('/import')
    // The first file input is the workbook's; the authority-code import has its own below it.
    await page.locator('input[type="file"]').first().setInputFiles(FIXTURE)

    const result = page.getByRole('region', { name: 'نتيجة المطابقة' })
    await expect(result).toContainText('8 / 8')
    // The fixture keeps the 2026-01-08 typo, so two statuses differ and say why.
    await expect(result).toContainText('سبب محتمل: تاريخ الحركات الست')

    await page.getByRole('button', { name: 'استورد', exact: true }).click()
    await expect(page.getByText('تم الاستيراد')).toBeVisible({ timeout: 30_000 })

    await page.reload()
    await expect(page.getByText(/اتستورد قبل كده بتاريخ \d{2}\/\d{2}\/\d{4}/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'استورد', exact: true })).toHaveCount(0)

    // Compared again after the import: the week is recorded, and is still there after a reload.
    await page.locator('input[type="file"]').first().setInputFiles(FIXTURE)
    await expect(page.getByTestId('parity-saved')).toContainText('اتسجّلت للأسبوع ده')
    await page.reload()
    const weeks = page.getByRole('list', { name: 'المقارنات الأسبوعية' })
    await expect(weeks.getByRole('listitem')).toHaveCount(1)
    await expect(weeks).toContainText('8 / 8')
    // Nothing was recorded since the import, so the match proves nothing yet.
    await expect(weeks).toContainText('من غير حركة جديدة')
    await expect(page.getByTestId('retirement')).toContainText('0 من 4')
  })

  test('an item written by hand keeps its values, except the ones taken from the file', async ({
    page,
    request,
  }) => {
    await clearStore(request)
    // In the fixture: "صنف تجريبي باء", 8 pounds.
    await seedItems(request, [
      { code: 'AAA-02', page: 2, nameAr: 'اسم كتبته بإيدي', priceMinor: 900 },
    ])
    await signInAsOwner(page, 'test-owner')
    await expect(page.getByText('المخزن لسه فاضي')).toHaveCount(0)
    await page.goto('/import')
    await page.locator('input[type="file"]').first().setInputFiles(FIXTURE)

    const name = page.getByRole('group', { name: 'الاسم بالعربي' })
    await expect(name.getByRole('radio', { name: /في البرنامج/ })).toBeChecked()
    await name.getByText('صنف تجريبي باء').click()
    await expect(page.getByRole('group', { name: 'السعر' })).toContainText('9.00')
    await page.getByRole('button', { name: 'استورد', exact: true }).click()
    await expect(page.getByText('تم الاستيراد')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('picks-saved')).toContainText('صنف واحد')

    // The rest can still be taken later, from the same file.
    await page.reload()
    await page.locator('input[type="file"]').first().setInputFiles(FIXTURE)
    await expect(name).toHaveCount(0)
    await page.getByRole('group', { name: 'السعر' }).getByText('8.00').click()
    await page.getByTestId('save-picks').click()
    await expect(page.getByTestId('picks-saved')).toBeVisible()
    await expect(page.getByRole('group', { name: 'السعر' })).toHaveCount(0)
  })
})

test('the import route renders an Arabic screen even without Firebase config', async ({ page }) => {
  await page.goto('/import')
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  await expect(heading).toHaveText(/[؀-ۿ]/)
})
