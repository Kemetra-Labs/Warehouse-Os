import { expect, test, type Page } from '@playwright/test'
import { addRequest, approveIssue, fillBatchHeader, openTraining, postedSeal } from './flows'

/** Counts the first two nails of the made-up store (one name, two sizes) and posts the count. */
async function countNails(page: Page, counted: readonly [number, number]): Promise<void> {
  await page.goto('/count')
  await page.getByLabel('هتجرد إيه؟').selectOption('مسامير')
  await page.getByRole('button', { name: 'ابدأ الجرد' }).click()
  const fields = page.getByLabel('العدد الفعلي: مسمار قشري')
  await fields.nth(0).fill(String(counted[0]))
  await fields.nth(1).fill(String(counted[1]))
  await page.getByRole('button', { name: 'راجع الفروق' }).click()
  await page.getByRole('button', { name: 'اعتماد', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'أيوه، اعتمد الجرد' }).click()
  await expect(postedSeal(page)).toBeVisible()
}

test('an item short in two counts is listed, with what was issued between them', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await openTraining(page)
  // 48 on the book, and two of the other size over: they may have been taken for each other.
  await countNails(page, [46, 32])
  await page.goto('/')
  await page.getByRole('link', { name: 'صرف لمندوب' }).click()
  await fillBatchHeader(page, 'مندوب تدريب 1')
  await addRequest(page, 'TRN-04', 6)
  await approveIssue(page)
  await countNails(page, [37, 32])

  await page.goto('/count')
  await page.getByRole('link', { name: 'الأصناف اللي بتطلع ناقصة كل جرد' }).click()
  const row = page.getByRole('list', { name: 'العجز المتكرر في الجرد' }).getByRole('listitem')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('طلع ناقص في 2 من 2')
  await expect(row).toContainText('1 من 2 ليه تفسير')
  await page.screenshot({ path: test.info().outputPath('list.png'), fullPage: true })
  await row.getByRole('link').click()

  const counts = page.getByRole('list', { name: 'كل جرد نقص فيه' }).getByRole('listitem')
  await expect(counts).toHaveCount(2)
  await expect(counts.first()).toContainText('طلع زيادة بنفس العدد')
  await expect(counts.last()).toContainText('اتصرف 6')
  await expect(counts.last()).toContainText('ما لقيناش تفسير في الدفتر')
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(wide).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('item.png'), fullPage: true })

  await page
    .getByRole('list', { name: 'اللي اتصرف قبل كل عجز' })
    .getByRole('listitem')
    .last()
    .getByRole('link')
    .click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('دفعة')
})
