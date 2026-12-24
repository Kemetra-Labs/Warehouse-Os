import { expect, test } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import { backHome, receiveOneLine } from './flows'

/**
 * The backup's whole reason to exist (US6): download it, lose the database, restore the file, and
 * the stock is back. The rows already pasted into the workbook must not be offered again.
 */
const OWNER_UID = 'test-owner'

test.describe('back up and restore', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test('a restored store has the same stock and remembers the pasted rows', async ({
    page,
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(120_000)
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'BKP-01', page: 401, nameAr: 'صنف النسخة', priceMinor: 1_500 },
    ])
    await signInAsOwner(page, OWNER_UID)
    await receiveOneLine(page, {
      deliveryNo: 'BKP-1',
      pageNo: 401,
      itemName: 'صنف النسخة',
      qty: 7,
    })
    await waitForEntry(request, 'receipt.deliveryNo', 'BKP-1')
    await backHome(page)

    // Paste the ledger row into the workbook, so the backup has something to remember.
    await page.goto('/exports')
    const ledger = page.getByTestId('ledger-count')
    await expect(ledger).toContainText('1 سطر جديد')
    const rows = page.waitForEvent('download')
    await page.getByRole('button', { name: /نزّل ملف السطور/ }).click()
    await rows
    await page.getByRole('button', { name: 'تم اللصق', exact: true }).click()
    await expect(ledger).toContainText('مفيش سطور جديدة')

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'نزّل نسخة احتياطية' }).click()
    const file = testInfo.outputPath('backup.xlsx')
    await (await download).saveAs(file)
    await expect(page.getByTestId('backup-done')).toBeVisible()
    await page.close()

    // The database is lost. A new device (nothing cached) restores the file.
    await clearStore(request)
    const context = await browser.newContext()
    const fresh = await context.newPage()
    await signInAsOwner(fresh, OWNER_UID)
    await expect(fresh.getByText('المخزن لسه فاضي')).toBeVisible()
    await fresh.goto('/exports')
    await fresh.getByLabel('ملف النسخة الاحتياطية').setInputFiles(file)
    await expect(fresh.getByTestId('restore-sound')).toHaveText('الملف سليم وكامل.')
    await expect(fresh.getByTestId('restore-summary')).toContainText('حركات هتتضاف: 1')
    await fresh.getByText('الأصناف اللي هتتضاف (1)').click()
    await expect(fresh.getByText('صنف النسخة (BKP-01): رصيده هيبقى 7')).toBeVisible()
    // The network drops as it writes: the screen says so, and goes on when it is back.
    const writes = '**/google.firestore.v1.Firestore/Write/**'
    await fresh.route(writes, (route) => route.abort())
    await fresh.getByRole('button', { name: 'استعد دلوقتي' }).click()
    await expect(fresh.getByTestId('stalled')).toBeVisible({ timeout: 25_000 })
    await expect(fresh.getByTestId('restore-done')).toHaveCount(0)
    await fresh.unroute(writes)
    await expect(fresh.getByTestId('restore-done')).toBeVisible({ timeout: 60_000 })
    await expect(fresh.getByTestId('ledger-count')).toContainText('مفيش سطور جديدة')
    await fresh.goto('/items/BKP-01')
    await expect(fresh.getByTestId('item-balance')).toHaveText('7')
    await context.close()
  })
})
