import { expect, test, type Locator } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  findDoc,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import { approveReceipt, field, openLineByPage, startIssue, startReceipt, toReview } from './flows'

/** What a phone must keep: the next step in reach, and work that is there after a reload. */
const OWNER_UID = 'test-owner'

const ITEMS = [
  { code: 'PHN-01', page: 701, nameAr: 'صنف الموبايل', priceMinor: 1_000 },
  { code: 'PHN-02', page: 702, nameAr: 'صنف تاني', priceMinor: 1_000 },
]

/** On the screen as it is, without scrolling, and nothing drawn over it. */
async function expectInReach(target: Locator): Promise<void> {
  await expect(target).toBeInViewport({ ratio: 1 })
  const hit = await target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })
  expect(hit).toBe(true)
}

test.describe('on a phone', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test.beforeEach(async ({ page, request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, ITEMS)
    await seedStock(
      request,
      ITEMS.map((i, n) => ({
        id: `stock-${i.code}`,
        itemCode: i.code,
        qty: 40,
        batchNo: `P${n}`,
        expiry: '2031-01',
        priceMinor: 1_000,
      })),
    )
    await signInAsOwner(page, OWNER_UID)
  })

  test('a receipt: reload goes on with it, the reason is one tap, and it posts', async ({
    page,
    request,
  }) => {
    await expectInReach(page.getByRole('link', { name: 'استلام طلبية جديدة' }))
    await startReceipt(page, 'PHN-1')
    await expect(page).toHaveURL(/\/receive\/[0-9a-f-]+$/)
    const card = await openLineByPage(page, 701, 'صنف الموبايل')
    await field(card, 'الكمية في الفاتورة').fill('5')
    await field(card, 'اللي اتعدّ').fill('4')
    await card.getByRole('button', { name: 'لم يصل' }).click()
    await expect(page.getByTestId('saved-as-draft')).toBeVisible()
    await expect(page.getByRole('banner')).toBeHidden()
    await toReview(page).click()
    await expect(page.getByText('السبب: لم يصل')).toBeVisible()
    // The autosave comes a moment after the last change: wait until the line is in the draft.
    await expect
      .poll(async () => {
        const doc = await findDoc(request, 'drafts', 'deliveryNo', 'PHN-1')
        return JSON.stringify(doc?.fields.lines ?? null)
      })
      .toContain('لم يصل')

    await page.reload()
    await expect(page.getByText('السبب: لم يصل')).toBeVisible()
    await approveReceipt(page)
    await waitForEntry(request, 'receipt.deliveryNo', 'PHN-1')
  })

  test('an issue: reload goes on with it, home offers it, and it can be deleted', async ({
    page,
  }) => {
    await startIssue(page, 'مندوب الموبايل', 'PHN-01', 3)
    await expect(page).toHaveURL(/\/issue\/[0-9a-f-]+$/)
    await page.waitForTimeout(700) // the autosave's own delay
    await page.reload()
    const item = page.getByTestId('issue-item')
    await expect(item.getByLabel(/الكمية المطلوبة/)).toHaveValue('3')
    // Back is home, not a blank batch.
    await page.goBack()
    const open = page.getByRole('list', { name: 'شغل مفتوح' }).getByRole('link')
    await expect(open).toContainText('مندوب الموبايل')
    await expectInReach(page.getByRole('link', { name: 'صرف لمندوب' }))

    await open.click()
    await page.getByRole('button', { name: 'امسح المسودة دي' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'لأ، سيبها' }).click()
    await expect(item).toBeVisible()
    await page.getByRole('button', { name: 'امسح المسودة دي' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'أيوه، امسحها' }).click()
    await expect(page.getByRole('link', { name: 'صرف لمندوب' })).toBeVisible()
    await expect(open).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('link', { name: 'صرف لمندوب' })).toBeVisible()
    await expect(open).toHaveCount(0)
  })

  test('the search of a count and the settlements filter stay in view', async ({
    page,
    request,
  }) => {
    await seedItems(
      request,
      Array.from({ length: 25 }, (_, i) => ({
        code: `PHX-${i + 10}`,
        page: 710 + i,
        nameAr: `صنف طويل ${i + 1}`,
        priceMinor: 100,
      })),
    )
    await page.goto('/items')
    await expectInReach(page.getByRole('button', { name: /^تسويات/ }))

    await page.goto('/count')
    await page.getByRole('button', { name: 'ابدأ الجرد' }).click()
    await expect(page.getByTestId('count-progress')).toContainText('من 27')
    await page.mouse.wheel(0, 1200)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500)
    await expectInReach(page.getByRole('searchbox', { name: 'بحث في الجرد' }))
  })
})
