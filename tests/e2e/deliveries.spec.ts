import { expect, test } from '@playwright/test'
import { cairoToday } from '../../src/domain/dates'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  getDocFields,
  intOf,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  stringOf,
} from './emulatorApi'

/** An order is recorded, comes, and is asked for again: the first one still tells how long it took. */
const OWNER_UID = 'test-owner'
const CODE = 'DLV-01'
const NAME = 'شريحة التزام'
const daysAgo = (n: number): string => cairoToday(new Date(Date.now() - n * 86_400_000))

test('an order that came keeps its days when the item is ordered again', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(90_000)
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [{ code: CODE, page: 701, nameAr: NAME, priceMinor: 9_000 }])
  const bought = { itemCode: CODE, batchNo: 'D1', expiry: '2031-01' }
  await seedStock(request, [
    {
      ...bought,
      id: 'dlv-old',
      qty: 1,
      priceMinor: 8_000,
      businessDate: daysAgo(60),
      supplier: 'الأمل',
    },
    { ...bought, id: 'dlv-old-out', qty: -1, priceMinor: 8_000, type: 'تسوية', reason: 'اختبار' },
  ])
  await signInAsOwner(page, OWNER_UID)

  const order = async (day: string, qty: string): Promise<void> => {
    await page.getByRole('button', { name: 'سجّل اللي اتطلب' }).click()
    await page.getByLabel('اتطلب يوم').fill(day)
    await page.getByLabel(`الكمية المطلوبة من ${NAME}`).fill(qty)
    await page.getByRole('button', { name: 'سجّل 1 صنف في الطريق' }).click()
    await expect(page.getByRole('list', { name: 'في الطريق' })).toContainText(NAME)
  }
  await page.goto('/reports/reorder')
  await order(daysAgo(20), '5')

  // It comes 12 days after, from another company and dearer, and goes out of the store again.
  await seedStock(request, [
    {
      ...bought,
      id: 'dlv-new',
      qty: 5,
      priceMinor: 9_500,
      businessDate: daysAgo(8),
      supplier: 'النيل',
    },
    { ...bought, id: 'dlv-new-out', qty: -5, priceMinor: 9_500, type: 'تسوية', reason: 'اختبار' },
  ])
  await expect(page.getByRole('list', { name: 'في الطريق' })).toHaveCount(0)
  await expect(page.getByText('أرخص عند الأمل').first()).toBeVisible()

  await page.getByRole('button', { name: 'سجّل اللي اتطلب' }).click()
  const compared = page.getByRole('list', { name: `سعر ${NAME} عند كل شركة` })
  await expect(compared.getByRole('listitem')).toHaveText([
    /الأمل.*الأرخص.*80\.00/,
    /النيل.*95\.00.*بتوصّل عادةً في 12 يوم/,
  ])
  await page.keyboard.press('Escape')
  await order(daysAgo(0), '4')

  const path = `pastOrders/${CODE}_${daysAgo(20)}`
  await expect.poll(async () => intOf((await getDocFields(request, path))?.qty)).toBe(5)
  expect(stringOf((await getDocFields(request, path))?.closedOn)).toBe(daysAgo(0))

  await page.goto('/more')
  await page.getByRole('link', { name: /التزام الشركات/ }).click()
  const companies = page.getByRole('list', { name: 'الشركات' }).getByRole('listitem')
  await expect(companies.filter({ hasText: 'النيل' })).toContainText('المعتاد12 يوم')
  await expect(companies.filter({ hasText: 'مورد اختبار' })).toContainText('لسه جاي صنف واحد')

  // The rest will not come: the order is put away as one the company did not keep.
  await page.goto('/reports/reorder')
  await page.getByRole('button', { name: `عدّل طلب ${NAME}` }).click()
  await page.getByRole('button', { name: 'مش جاي خلاص، شيله من الطلبات' }).click()
  await page.getByRole('button', { name: 'الشركة مش هتجيبه' }).click()
  await expect(page.getByRole('list', { name: 'في الطريق' })).toHaveCount(0)
  await page.goto('/reports/delivery')
  await expect(companies.filter({ hasText: 'مورد اختبار' })).toContainText(
    'ما كمّلتش صنف واحد (4 قطع)',
  )
})
