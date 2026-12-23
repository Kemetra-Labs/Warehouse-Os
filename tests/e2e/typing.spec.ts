import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
} from './emulatorApi'
import { field, openLineByPage, startIssue, startReceipt } from './flows'

/**
 * Numbers typed the way a thumb types them: a tap on the field, then the digits. The other tests
 * use `fill`, which empties the field first, so they cannot see digits joining the old number.
 */
const OWNER_UID = 'test-owner'

async function tapAndType(page: Page, target: Locator, digits: string): Promise<void> {
  await target.tap()
  await page.keyboard.type(digits)
}

test.describe('typing a number on the phone', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test.beforeEach(async ({ page, request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'TYP-01', page: 601, nameAr: 'صنف الكتابة', priceMinor: 1_000 },
    ])
    await seedStock(request, [
      {
        id: 'stock-TYP-01',
        itemCode: 'TYP-01',
        qty: 40,
        batchNo: 'T1',
        expiry: '2031-01',
        priceMinor: 1_000,
      },
    ])
    await signInAsOwner(page, OWNER_UID)
  })

  test('issue: the typed quantity replaces the one piece', async ({ page }) => {
    await startIssue(page, 'مندوب الكتابة', 'TYP-01', 1)
    const qty = page.getByTestId('issue-item').getByLabel(/الكمية المطلوبة/)
    await qty.blur()
    await tapAndType(page, qty, '6')
    await expect(qty).toHaveValue('6')
    await qty.blur()
    await tapAndType(page, qty, '12')
    await expect(qty).toHaveValue('12')
  })

  test('receipt: the count, and an expiry with no slash', async ({ page }) => {
    await startReceipt(page, 'TYP-1')
    const card = await openLineByPage(page, 601, 'صنف الكتابة')
    const counted = field(card, 'اللي اتعدّ')
    await counted.blur()
    await tapAndType(page, counted, '8')
    await expect(counted).toHaveValue('8')
    const expiry = field(card, 'الصلاحية')
    await tapAndType(page, expiry, '032031')
    await field(card, 'رقم التشغيلة').tap()
    await expect(expiry).toHaveValue('03/2031')
  })

  test('count: a corrected count replaces the first', async ({ page }) => {
    await page.goto('/count')
    await page.getByRole('button', { name: 'ابدأ الجرد' }).click()
    const qty = page.getByLabel(/العدد الفعلي/)
    await tapAndType(page, qty, '7')
    await qty.blur()
    await tapAndType(page, qty, '35')
    await expect(qty).toHaveValue('35')
  })
})
