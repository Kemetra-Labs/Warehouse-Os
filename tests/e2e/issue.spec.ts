import { expect, test } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  findDoc,
  idOf,
  intOf,
  movementsOf,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  stringOf,
  waitForEntry,
  type SeedStock,
} from './emulatorApi'
import {
  addRequest,
  approveIssue,
  backHome,
  fillBatchHeader,
  installFakeDetector,
  postedSeal,
  scan,
  startIssue,
} from './flows'

/**
 * Issuing to the representative, end to end (US3), then cancelling it (US5): an item in stock, a
 * short one covered by a substitute, one issued below zero with a reason.
 */
const OWNER_UID = 'test-owner'
const REP = 'مندوب اختبار الصرف'
const CATEGORY = 'فئة الصرف الناقص'

const stock = (itemCode: string, qty: number, priceMinor: number): SeedStock => ({
  id: `stock-${itemCode}`,
  itemCode,
  qty,
  batchNo: 'B1',
  expiry: '2031-01',
  priceMinor,
})

test.describe('issue to the representative', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test.beforeAll(async ({ request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'ISS-01', page: 201, nameAr: 'صنف صرف كامل', priceMinor: 12_000 },
      {
        code: 'ISS-02',
        page: 202,
        nameAr: 'صنف صرف ناقص',
        priceMinor: 289_570,
        category: CATEGORY,
      },
      {
        code: 'ISS-03',
        page: 203,
        nameAr: 'صنف صرف بديل',
        priceMinor: 289_570,
        category: CATEGORY,
      },
      {
        code: 'ISS-04',
        page: 204,
        nameAr: 'صنف صرف بالسالب',
        priceMinor: 5_000,
        category: 'فئة لوحده',
      },
    ])
    await seedStock(request, [
      stock('ISS-01', 30, 12_000),
      stock('ISS-02', 4, 289_570),
      stock('ISS-03', 3, 289_570),
      stock('ISS-04', 1, 5_000),
    ])
  })

  test('issue, substitute, go below zero with a reason, post, return some, then cancel', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000)
    await signInAsOwner(page, OWNER_UID)
    await startIssue(page, REP, 'ISS-01', 8)
    const card = (name: string) => page.getByTestId('issue-item').filter({ hasText: name })
    await expect(card('صنف صرف كامل')).toHaveAttribute('data-state', 'covered')

    // 1. Six asked, four in stock: a substitute covers the other two.
    await addRequest(page, 'ISS-02', 6)
    const short = card('صنف صرف ناقص')
    await expect(short).toContainText('ناقص 2')
    await short.getByRole('button', { name: 'هات بديل' }).click()
    const sheet = page.getByRole('dialog', { name: /بديل لـ 2/ })
    await expect(sheet.getByRole('listitem')).toHaveCount(1)
    await expect(sheet).toContainText('صنف صرف بديل')
    await sheet.getByRole('button', { name: 'صرف 2 بديل' }).click()
    await expect(short).toHaveAttribute('data-state', 'covered')

    // 2. Three asked, one in stock, no substitute: the review refuses it until it has a reason.
    await addRequest(page, 'ISS-04', 3)
    await page.getByRole('button', { name: /^راجع/ }).click()
    await expect(page.getByRole('button', { name: 'اعتماد', exact: true })).toBeDisabled()
    await page.getByRole('button', { name: 'ارجع للأصناف' }).click()
    const negative = card('صنف صرف بالسالب')
    await negative.getByRole('button', { name: 'هات بديل' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'صرف بالسالب + سبب' }).click()
    const reason = page.getByRole('dialog', { name: 'سبب الصرف بالسالب' })
    await reason.getByRole('button', { name: 'حالة مستعجلة' }).click()
    await reason.getByRole('button', { name: 'حفظ السبب' }).click()
    await expect(negative).toContainText('السبب: حالة مستعجلة')
    await approveIssue(page)

    // 3. The totals (8 x 120 + 6 x 2,895.70 + 3 x 50) and what the server has.
    await expect(page.getByTestId('totals')).toContainText('18,484.20')
    const entry = await waitForEntry(request, 'issue.rep', REP)
    expect(
      movementsOf(entry).map((m) => [stringOf(m.itemCode), intOf(m.qty), stringOf(m.type)]),
    ).toEqual([
      ['ISS-01', 8, 'صرف'],
      ['ISS-02', 4, 'صرف'],
      ['ISS-03', 2, 'صرف'],
      ['ISS-04', 3, 'صرف'],
    ])
    await backHome(page)
    await expect(page.getByRole('button', { name: /صنف صرف بالسالب/ })).toContainText(
      'تسوية معلّقة',
    )

    // 4. Three of the eight come back unused: they go in against the batch, and show on the item.
    await page.goto(`/issue/${idOf(entry)}`)
    await page.getByRole('button', { name: 'رجّع أصناف من الدفعة' }).click()
    const back = page.getByRole('dialog', { name: /مرتجع من دفعة/ })
    await back.getByLabel('رجع كام: ISS-01').fill('3')
    await back.getByRole('button', { name: 'سجّل المرتجع (3)' }).click()
    await expect(page.getByTestId('batch-returns')).toContainText('3')
    await page.goto('/reports/item/ISS-01')
    await expect(page.getByRole('list', { name: 'حركة الصنف' })).toContainText('رجع من المندوب')

    // 5. Cancelling needs a reason; it reverses the batch and the return, and every balance comes back.
    await page.goto(`/issue/${idOf(entry)}`)
    await expect(postedSeal(page)).toBeVisible()
    await page.getByRole('button', { name: 'إلغاء الدفعة', exact: true }).click()
    const cancel = page.getByRole('dialog', { name: 'سبب إلغاء الدفعة' })
    const confirm = cancel.getByRole('button', { name: 'تأكيد إلغاء الدفعة' })
    await expect(confirm).toBeDisabled()
    await cancel.getByLabel('السبب').fill('اتصرفت للمندوب الغلط')
    await confirm.click()
    await expect(page.getByTestId('cancelled-note')).toContainText('اتصرفت للمندوب الغلط')
    expect(movementsOf(await waitForEntry(request, 'target', idOf(entry)))).toHaveLength(5)

    // 5. A corrected copy, offline: another number, everything as it was, substitute and reason
    // included.
    await page.context().setOffline(true)
    await page.getByRole('button', { name: 'اعمل نسخة مصححة' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('صرف · دفعة 2')
    await expect(page.getByTestId('issue-item')).toHaveCount(3)
    await expect(card('صنف صرف ناقص')).toHaveAttribute('data-state', 'covered')
    await expect(card('صنف صرف بالسالب')).toContainText('السبب: حالة مستعجلة')
    await page.context().setOffline(false)
    await page.reload()
    await expect(page.getByTestId('issue-item')).toHaveCount(3)

    for (const [code, balance] of [
      ['ISS-01', '30'],
      ['ISS-04', '1'],
    ]) {
      await page.goto(`/items/${code}`)
      await expect(page.getByTestId('item-balance')).toHaveText(balance!)
    }
  })

  test('keeps what a batch asks for as a kit, and adds it again in one tap', async ({
    page,
    request,
  }) => {
    await signInAsOwner(page, OWNER_UID)
    await page.getByRole('link', { name: 'صرف لمندوب' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('دفعة')
    await fillBatchHeader(page, 'مندوب الأطقم')
    await addRequest(page, 'ISS-01', 2)
    const card = page.getByTestId('issue-item').filter({ hasText: 'ISS-01' })
    const qty = card.getByLabel(/الكمية المطلوبة/)

    const open = page.getByRole('button', { name: 'أطقم جاهزة' })
    await open.click()
    const sheet = page.getByRole('dialog', { name: 'أطقم جاهزة' })
    await sheet.getByLabel(/كطقم/).fill('طقم تجربة')
    await sheet.getByRole('button', { name: 'احفظ الطقم' }).click()
    await expect(sheet.getByRole('list', { name: 'الأطقم' })).toContainText('طقم تجربة')
    await sheet.getByRole('button', { name: /^طقم تجربة/ }).click()
    await expect(qty).toHaveValue('4')
    await page.getByTestId('undo').getByRole('button', { name: 'تراجع' }).click()
    await expect(qty).toHaveValue('2')

    // The server took it, under the rules: it is there after a reload.
    await expect.poll(() => findDoc(request, 'kits', 'name', 'طقم تجربة')).not.toBeNull()
    await page.reload()
    await open.click()
    await expect(sheet.getByRole('list', { name: 'الأطقم' })).toContainText('طقم تجربة')
    const shots = process.env.KIT_SHOTS
    if (shots) await page.screenshot({ path: `${shots}/kits.png` })
  })

  test('reads the printed cards with the camera, one piece for each read', async ({ page }) => {
    await installFakeDetector(page)
    await signInAsOwner(page, OWNER_UID)
    await page.getByRole('link', { name: 'صرف لمندوب' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('دفعة')
    await fillBatchHeader(page, 'مندوب الكاميرا')
    await page.getByRole('button', { name: 'اقرا بالكاميرا' }).click()
    await expect(page.locator('video')).toBeVisible()

    const qty = page
      .getByTestId('issue-item')
      .filter({ hasText: 'ISS-01' })
      .getByLabel(/الكمية المطلوبة/)
    await scan(page, 'ISS-01', 'code_128')
    await expect(qty).toHaveValue('1')
    await page.waitForTimeout(1_800) // the same card counts again only after it left the view
    await scan(page, 'ISS-01', 'code_128')
    await expect(qty).toHaveValue('2')
    await expect(page.getByTestId('last-read')).toContainText('المطلوب 2')

    // The docked bar never covers the item that was just read.
    await page.waitForTimeout(400) // the camera rests for a moment after each read
    await scan(page, 'ISS-03', 'code_128')
    const card = page.getByTestId('issue-item').filter({ hasText: 'ISS-03' })
    await expect(card).toBeInViewport({ ratio: 1 })
    const bar = await page.locator('[data-task-bar]').boundingBox()
    expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1)
  })
})
