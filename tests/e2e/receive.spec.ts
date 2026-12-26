import { expect, test } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  getDocFields,
  intOf,
  movementsOf,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
  stringOf,
  stringsOf,
  waitForEntry,
} from './emulatorApi'
import {
  approveReceipt,
  backHome,
  field,
  fillLine,
  installFakeDetector,
  pill,
  scan,
  startReceipt,
  toReview,
} from './flows'

/**
 * Receiving, end to end (US2): a scanned barcode, a typed page number, a barcode the store does
 * not know, a count that differs from the invoice, a price change, then posting. The camera is the
 * browser's fake device; only the detector is replaced (`installFakeDetector`).
 */
const OWNER_UID = 'test-owner'
const KNOWN_GTIN = '6001234500018'
const UNKNOWN_GTIN = '6221234567891'

test.describe('receive an order', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test.beforeAll(async ({ request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      {
        code: 'RCV-01',
        page: 91,
        nameAr: 'صنف استلام ألف',
        priceMinor: 1250,
        gtins: [KNOWN_GTIN],
      },
      { code: 'RCV-02', page: 92, nameAr: 'صنف استلام باء', priceMinor: 800 },
      { code: 'RCV-03', page: 93, nameAr: 'صنف استلام جيم', priceMinor: 500 },
    ])
  })

  test('scan, type, link an unknown barcode, explain a difference, post', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    await installFakeDetector(page)
    await signInAsOwner(page, OWNER_UID)
    await startReceipt(page, 'RCV-1001')
    const card = page.getByTestId('pending-line')

    // 1. A scan finds the item, and a second box of it adds one to the count.
    await scan(page, KNOWN_GTIN)
    await expect(card).toContainText('صنف استلام ألف')
    await expect(field(card, 'اللي اتعدّ')).toHaveValue('1')
    await page.waitForTimeout(1_800) // the same box counts again only after it left the view
    await scan(page, KNOWN_GTIN)
    await expect(field(card, 'اللي اتعدّ')).toHaveValue('2')
    await fillLine(card, { batchNo: 'B-100', expiry: '03/2031', invoiced: 2, counted: 2 })
    await card.getByRole('button', { name: /^السعر/ }).click()
    await field(card, 'السعر').fill('13')
    await expect(card.locator('[data-changed="true"]')).toContainText('12.50')

    // 2. A page number lists its item; choosing it moves the ready line up and opens this one.
    await page.getByRole('search').getByRole('combobox').fill('92')
    await page.getByRole('option', { name: /صنف استلام باء/ }).click()
    await expect(page.getByTestId('saved-line')).toHaveCount(1)
    await fillLine(card, { batchNo: 'B-200', expiry: '11/2030', invoiced: 50, counted: 48 })

    // 3. An unknown barcode: review is refused until the item is picked.
    // The camera waits while a field is being typed in; Enter puts the keyboard away.
    await field(card, 'اللي اتعدّ').press('Enter')
    await scan(page, UNKNOWN_GTIN)
    await expect(card).toContainText('مش معروف')
    await expect(page.getByTestId('saved-line')).toHaveCount(2)
    const review = toReview(page)
    await review.click()
    await expect(page.getByTestId('notice')).toContainText('اختار الصنف')
    await card.getByRole('button', { name: 'اختار الصنف' }).click()
    const picker = page.getByRole('dialog')
    await picker.getByRole('searchbox').fill('93')
    await picker.getByRole('button', { name: /صنف استلام جيم/ }).click()
    await fillLine(card, { batchNo: 'B-300', expiry: '01/2032', invoiced: 10, counted: 10 })

    // 4. The difference blocks posting until it has a reason.
    await expect(review).toContainText('3 سطور')
    await review.click()
    const post = page.getByRole('button', { name: 'اعتماد', exact: true })
    await expect(post).toBeDisabled()
    await page.getByRole('button', { name: 'اكتب سبب الفرق' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'ناقص من المورد' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'حفظ السبب' }).click()
    await expect(post).toBeEnabled()
    await approveReceipt(page)

    // 5. The server has what was counted, and the item learned its barcode.
    const lines = movementsOf(await waitForEntry(request, 'receipt.deliveryNo', 'RCV-1001'))
    expect(lines.map((m) => [stringOf(m.itemCode), intOf(m.qty), intOf(m.priceMinor)])).toEqual([
      ['RCV-01', 2, 1300],
      ['RCV-02', 48, 800],
      ['RCV-03', 10, 500],
    ])
    await expect
      .poll(async () => stringsOf((await getDocFields(request, 'items/RCV-03'))?.gtins))
      .toContain(UNKNOWN_GTIN)

    // 6. The item card shows the new balance and the new price.
    await backHome(page)
    await page.goto('/items/RCV-01')
    await expect(page.getByTestId('item-balance')).toHaveText('2')
    await expect(page.getByTestId('item-price')).toContainText('13.00')

    // 7. The two pieces the invoice charged and nobody found are followed until they are closed.
    await page.goto('/reports/missing')
    const owed = page.getByRole('list', { name: 'ناقص مستني' })
    await expect(owed).toContainText('الباقي 2 من 2')
    const shots = process.env.MISSING_SHOTS
    if (shots) await page.screenshot({ path: `${shots}/missing.png`, fullPage: true })
    await owed.getByRole('button', { name: 'اقفل الناقص ده' }).click()
    const sheet = page.getByRole('dialog', { name: 'اقفل الناقص' })
    await sheet.getByRole('button', { name: 'اتخصم بإشعار' }).click()
    await sheet.getByLabel('رقم إشعار الخصم').fill('CN-1')
    await page.waitForTimeout(600)
    if (shots) await page.screenshot({ path: `${shots}/sheet.png` })
    await sheet.getByRole('button', { name: 'سجّل' }).click()
    await expect(page.getByText('مفيش ناقص مستني')).toBeVisible()
    // The server took it, under the rules: it is still closed after a reload.
    await expect(pill(page, 'synced')).toBeVisible()
    await page.reload()
    await page.getByText('اتقفل (1)').click()
    await expect(page.getByRole('list', { name: 'ناقص اتقفل' })).toContainText('إشعار خصم CN-1')
    if (shots) await page.screenshot({ path: `${shots}/closed.png`, fullPage: true })
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByRole('list', { name: 'ناقص اتقفل' })).toBeHidden()
  })
})
