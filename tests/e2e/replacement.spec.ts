import { expect, test } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
} from './emulatorApi'

const OWNER_UID = 'test-owner'
const COMPANY = 'شركة النيل للمستلزمات الطبية وتجهيز المستشفيات'
const LONG_BATCH = 'LOT-2026-REPLACEMENT-0001-A'

/** `YYYY-MM`, so many months from now. */
const monthAhead = (n: number): string => {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1))
    .toISOString()
    .slice(0, 7)
}

test.describe('asking a company to replace batches near their expiry', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test('from the expiry list to one company’s paper', async ({ page, request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'RPL-01', page: 801, nameAr: 'مسمار قرب ينتهي ذاتي التثبيت طويل', priceMinor: 1_000 },
      { code: 'RPL-02', page: 802, nameAr: 'شريحة انتهت', priceMinor: 1_000 },
      { code: 'RPL-03', page: 803, nameAr: 'صنف شركة تانية', priceMinor: 1_000 },
    ])
    const stock = (n: number, months: number, supplier: string, batchNo: string) => ({
      id: `rpl-${n}`,
      itemCode: `RPL-0${n}`,
      qty: 6,
      batchNo,
      expiry: monthAhead(months),
      priceMinor: 1_000,
      supplier,
    })
    await seedStock(request, [
      stock(1, 1, COMPANY, LONG_BATCH),
      stock(2, -2, COMPANY, 'OLD-1'),
      stock(3, 1, 'الأمل', 'HOPE-1'),
    ])
    await signInAsOwner(page, OWNER_UID)

    await page.goto('/reports/expiry')
    await page.getByRole('button', { name: 'اطلب استبدالها' }).click()
    await page.getByRole('link', { name: COMPANY }).click()
    await page.getByRole('textbox', { name: LONG_BATCH }).fill('4')
    await page.getByRole('checkbox', { name: /شريحة انتهت/ }).uncheck()
    await expect(page.getByRole('button', { name: 'ابعت الطلب على واتساب' })).toBeEnabled()
    await expect(page.getByRole('table')).toBeHidden()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0)

    await page.emulateMedia({ media: 'print' })
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await expect(page.getByRole('row')).toHaveCount(3)
    await expect(page.getByRole('row').nth(1)).toContainText(LONG_BATCH)
    await expect(page.getByText(`السادة / ${COMPANY}`)).toBeVisible()
    await expect(page.getByText('HOPE-1')).toHaveCount(0)
  })
})
