import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  findDoc,
  loadRules,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import {
  approveReceipt,
  backHome,
  field,
  fillLine,
  openLineByPage,
  pill,
  receiveOneLine,
  startReceipt,
  toReview,
} from './flows'
import { docNo } from '../../src/domain/itemLabel'

/** A document the server refuses: the reason is told, and it is corrected or cancelled (#40). */
const OWNER_UID = 'test-owner'
const SYNC = { timeout: 30_000 }
const ITEM = { pageNo: 401, itemName: 'صنف مرفوض', qty: 6 }

test.describe('a refused document', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(120_000)

  const rules = EMULATORS ? readFileSync('firestore.rules', 'utf8') : ''
  // Rules older than the app: they take drafts, and no receipt.
  const older = rules.replace("d.kind in ['receipt', ", 'd.kind in [')

  test.beforeEach(async ({ request, page }) => {
    expect(older).not.toBe(rules)
    await loadRules(request, rules)
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'REF-01', page: ITEM.pageNo, nameAr: ITEM.itemName, priceMinor: 1_000 },
    ])
    await signInAsOwner(page, OWNER_UID)
  })
  test.afterEach(({ request }) => loadRules(request, rules))

  test('is corrected from its draft and posted again', async ({ page, request }) => {
    await loadRules(request, older)
    await receiveOneLine(page, { ...ITEM, deliveryNo: 'REF-1' })
    await expect(pill(page, 'failed')).toBeVisible(SYNC)
    await pill(page, 'failed').click()
    const card = page.locator('[data-status="failed"]')
    await expect(card).toContainText('غالباً قواعد السيرفر أقدم من الأبلكيشن')

    await loadRules(request, rules)
    await card.getByRole('button', { name: 'صلّحه' }).click()
    const line = page.getByTestId('saved-line')
    await line.getByRole('button').first().click()
    await field(line, 'الكمية في الفاتورة').fill('4')
    await field(line, 'اللي اتعدّ').fill('4')
    await toReview(page).click()
    await approveReceipt(page)
    await expect(pill(page, 'synced')).toBeVisible(SYNC)
    await waitForEntry(request, 'receipt.deliveryNo', 'REF-1')
    await page.goto('/items/REF-01')
    await expect(page.getByTestId('item-balance')).toHaveText('4')
    await page.goto('/unsent')
    await expect(page.getByText('كل المستندات اتبعتت')).toBeVisible(SYNC)
  })

  test('is cancelled with its draft, and brought back whole', async ({ page, request }) => {
    await loadRules(request, older)
    await startReceipt(page, 'REF-2')
    const card = await openLineByPage(page, ITEM.pageNo, ITEM.itemName)
    await fillLine(card, { batchNo: 'R1', expiry: '03/2031', invoiced: 6, counted: 6 })
    await toReview(page).click()
    // The draft is saved as it is posted, so that both hold the same.
    const saved = async () =>
      JSON.stringify(await findDoc(request, 'drafts', 'deliveryNo', 'REF-2'))
    await expect.poll(saved, SYNC).toContain('"countedQty":{"integerValue":"6"}')
    await approveReceipt(page)
    await expect(pill(page, 'failed')).toBeVisible(SYNC)
    await backHome(page)
    await expect(page.getByRole('link', { name: `إذن ${docNo('REF-2')}` })).toBeVisible(SYNC)
    await pill(page, 'failed').click()
    await page.getByRole('button', { name: 'الغيه', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'أيوه، الغيه' }).click()
    await expect(page.locator('[data-status="dropped"]')).toBeVisible()
    await expect(pill(page, 'synced')).toBeVisible(SYNC)
    await expect.poll(() => findDoc(request, 'drafts', 'deliveryNo', 'REF-2'), SYNC).toBeNull()

    await loadRules(request, rules)
    await page.getByRole('button', { name: 'رجّعه' }).click()
    await page.getByRole('button', { name: 'إعادة المحاولة' }).click()
    await waitForEntry(request, 'receipt.deliveryNo', 'REF-2')
    await expect(page.getByText('كل المستندات اتبعتت')).toBeVisible(SYNC)
  })
})
