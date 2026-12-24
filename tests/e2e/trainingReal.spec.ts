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
import { backHome, receiveOneLine } from './flows'

const OWNER_UID = 'test-owner'

test('training is entered from the real store and leaves it as it was', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [{ code: 'REA-01', page: 1, nameAr: 'صنف حقيقي', priceMinor: 100 }])
  await seedStock(request, [
    { id: 'real-1', itemCode: 'REA-01', qty: 9, batchNo: 'R', expiry: '2031-01', priceMinor: 100 },
  ])
  await signInAsOwner(page, OWNER_UID)
  await page.goto('/more')
  await page.getByRole('link', { name: 'وضع التدريب' }).click()
  await page.getByRole('button', { name: 'ابدأ التدريب' }).click()
  await expect(page.getByText('إنت في وضع التدريب')).toBeVisible()
  await page.goto('/items')
  await expect(page.getByText('TRN-01')).toBeVisible()
  await expect(page.getByText('REA-01')).toHaveCount(0)

  await page.goto('/')
  await receiveOneLine(page, { deliveryNo: '7200', pageNo: 4, itemName: 'مسمار قشري', qty: 5 })
  await backHome(page)
  await page.getByRole('button', { name: 'اخرج' }).click()
  await expect(page.getByText('إنت في وضع التدريب')).toHaveCount(0)

  await page.goto('/items')
  await expect(page.getByText('REA-01')).toBeVisible()
  await expect(page.getByText('TRN-01')).toHaveCount(0)
  await page.goto('/movements')
  await expect(page.getByText('REA-01').first()).toBeVisible()
  await expect(page.getByText('TRN-04')).toHaveCount(0)
})
