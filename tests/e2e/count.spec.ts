import { expect, test, type Page } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  intOf,
  movementsOf,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import { postedSeal } from './flows'

/** The stock count (الجرد): count, leave, come back, review, post, and take it back. */
const OWNER_UID = 'test-owner'

const field = (page: Page, name: string) => page.getByLabel(`العدد الفعلي: ${name}`)

test.describe('stock count', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test('counts two items of three, settles the one that differs, and cancels', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    const items = [
      { code: 'CNT-01', page: 501, nameAr: 'صنف ناقص', priceMinor: 1_000 },
      { code: 'CNT-02', page: 502, nameAr: 'صنف مظبوط', priceMinor: 2_000 },
      { code: 'CNT-03', page: 503, nameAr: 'صنف منسي', priceMinor: 3_000 },
    ]
    await seedItems(request, items)
    await seedStock(
      request,
      items.map((i) => ({
        id: `stock-${i.code}`,
        itemCode: i.code,
        qty: 10,
        batchNo: 'C1',
        expiry: '2031-01',
        priceMinor: i.priceMinor,
      })),
    )
    await signInAsOwner(page, OWNER_UID)

    await page.goto('/count')
    await page.getByRole('button', { name: 'ابدأ الجرد' }).click()
    await expect(page.getByTestId('count-progress')).toContainText('من 3')
    await field(page, 'صنف ناقص').fill('8')
    await field(page, 'صنف ناقص').press('Enter')
    await expect(field(page, 'صنف مظبوط')).toBeFocused()

    // Leaving keeps what was counted, and home offers to go on.
    await page.getByRole('button', { name: 'خروج' }).click()
    await page.getByRole('list', { name: 'جرد مفتوح' }).getByRole('link').click()
    await expect(field(page, 'صنف ناقص')).toHaveValue('8')
    await field(page, 'صنف مظبوط').fill('1x')
    await page.getByRole('button', { name: 'راجع الفروق' }).click()
    await expect(page.getByRole('alert')).toContainText('عدد مش صحيح')
    await field(page, 'صنف مظبوط').fill('10')

    await page.getByRole('button', { name: 'راجع الفروق' }).click()
    await expect(page.getByTestId('uncounted')).toContainText('1 صنف')
    const diffs = page.getByRole('list', { name: 'الفروق' }).getByRole('listitem')
    await expect(diffs).toHaveCount(1)
    await diffs.getByLabel(/سبب الفرق/).selectOption('تالف')
    await page.getByRole('button', { name: 'اعتماد', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'أيوه، اعتمد الجرد' }).click()
    await expect(postedSeal(page)).toBeVisible()

    const entry = await waitForEntry(request, 'kind', 'count')
    const movements = movementsOf(entry)
    expect(movements).toHaveLength(1)
    expect(intOf(movements[0]?.qty)).toBe(-2)

    await page.goto('/items/CNT-01')
    await expect(page.getByText('تالف').first()).toBeVisible()
    await page.goBack()

    await page.getByRole('button', { name: 'إلغاء الجرد' }).click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: 'العدّ كان غلط' }).click()
    await sheet.getByRole('button', { name: 'تأكيد إلغاء الجرد' }).click()
    await expect(page.getByTestId('cancelled-note')).toBeVisible()
    expect(await waitForEntry(request, 'kind', 'cancel')).not.toBeNull()
  })
})
