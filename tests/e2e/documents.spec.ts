import { expect, test } from '@playwright/test'
import {
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
} from './emulatorApi'
import { backHome, receiveOneLine } from './flows'

/**
 * Finding a paper again: by its number, among all the documents, and back to the same search.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'
const RUN = Date.now()
const PAGE = 1_000 + (Math.floor(RUN / 1000) % 8_000)
const letter = (i: number): string =>
  String.fromCharCode(65 + (Math.floor(RUN / 1000 / 26 ** i) % 26))
const CODE = `D${letter(1)}${letter(0)}-01`
const NAME = 'صنف للبحث عن المستند'
const DELIVERY = `DOC-${RUN}`

test('a posted receipt is found by its number, and back returns to the search', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(90_000)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [{ code: CODE, page: PAGE, nameAr: NAME, priceMinor: 500 }])
  await signInAsOwner(page, OWNER_UID)
  await receiveOneLine(page, { deliveryNo: DELIVERY, pageNo: PAGE, itemName: NAME, qty: 3 })
  await backHome(page)

  await page.getByRole('link', { name: 'المستندات', exact: true }).click()
  const search = page.getByRole('searchbox', { name: 'دوّر في المستندات' })
  await search.fill(DELIVERY)
  const found = page.getByTestId('document')
  await expect(found).toHaveCount(1)
  await expect(found).toContainText('شركة اختبار')
  await found.click()
  await expect(page).toHaveURL(/\/receive\//)

  await page.goBack()
  await expect(search).toHaveValue(DELIVERY)
  await expect(found).toHaveCount(1)

  // Offline, a document that has no cancel still opens, and fast typing keeps every key.
  await page.context().setOffline(true)
  await found.click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(DELIVERY)
  await page.goBack()
  await search.fill('')
  await search.pressSequentially('1001234567')
  await expect(search).toHaveValue('1001234567')
  await page.context().setOffline(false)

  // A search left for another, then back: the field and the list are the first one's again.
  await search.fill(DELIVERY)
  await page.getByRole('link', { name: 'المستندات', exact: true }).click()
  await expect(search).toHaveValue('')
  await search.fill('9999')
  await page.goBack()
  await expect(search).toHaveValue(DELIVERY)
  await expect(found).toHaveCount(1)

  const kinds = page.getByRole('navigation', { name: 'نوع المستند' })
  await kinds.getByRole('link', { name: 'صرف' }).click()
  await expect(page.getByTestId('documents-none')).toBeVisible()
  await kinds.getByRole('link', { name: 'حركات الأصناف' }).click()
  await expect(page).toHaveURL(/\/movements$/)
})
