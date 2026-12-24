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
import { fillBatchHeader } from './flows'

/** Where items are kept: set for several at once, seen while issuing, and the count's order. */
const OWNER_UID = 'test-owner'
const ITEMS = [
  { code: 'LOC-01', page: 601, nameAr: 'مسمار من غير مكان', priceMinor: 1_000, size: '4.5x30' },
  { code: 'LOC-02', page: 602, nameAr: 'شريحة الرف العاشر', priceMinor: 2_000, size: '3.5x120' },
  { code: 'LOC-03', page: 603, nameAr: 'شريحة الرف التاني', priceMinor: 3_000, size: '4.5' },
]

test('a place set on items shows while issuing and orders the count', async ({ page, request }) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(90_000)
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, ITEMS)
  await seedStock(
    request,
    ITEMS.map((i) => ({
      id: `stock-${i.code}`,
      itemCode: i.code,
      qty: 10,
      batchNo: 'L1',
      expiry: '2031-01',
      priceMinor: i.priceMinor,
    })),
  )
  await signInAsOwner(page, OWNER_UID)

  await page.goto('/items/locations')
  for (const [code, place] of [
    ['LOC-02', 'رف 10'],
    ['LOC-03', 'رف ٢'],
  ] as const) {
    await page.getByRole('checkbox', { name: new RegExp(code) }).check()
    await page.getByLabel('المكان', { exact: true }).fill(place)
    await page.getByRole('button', { name: 'سجّل 1 صنف' }).click()
    await expect(page.getByRole('checkbox', { name: new RegExp(code) })).toHaveCount(0)
  }

  await page.goto('/issue')
  await fillBatchHeader(page, 'مندوب المكان')
  const search = page.getByRole('search').getByRole('combobox')
  for (const { code } of ITEMS) {
    await search.fill(code)
    await expect(page.getByRole('option').filter({ hasText: code })).toBeVisible()
    await search.press('Enter')
  }
  const issued = page.getByTestId('issue-item')
  await expect(issued.filter({ hasText: 'LOC-03' })).toContainText('المكان: رف 2')
  await expect(issued.filter({ hasText: 'LOC-01' })).not.toContainText('المكان')

  // Shelf 2, shelf 10, then the item with no place: the paper sheet and the screen alike.
  const inOrder = [/LOC-03/, /LOC-02/, /LOC-01/]
  await page.goto('/reports/count-sheet')
  await expect(page.locator('tbody tr')).toHaveText(inOrder)
  await expect(page.locator('tbody tr').first()).toContainText('رف 2')
  await page.goto('/count')
  await page.getByRole('button', { name: 'ابدأ الجرد' }).click()
  await expect(page.getByRole('list', { name: 'أصناف الجرد' }).getByRole('listitem')).toHaveText(
    inOrder,
  )
})
