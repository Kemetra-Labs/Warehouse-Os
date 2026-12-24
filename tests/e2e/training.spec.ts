import { chromium, expect, test, type Page } from '@playwright/test'
import { addRequest, approveIssue, backHome, fillBatchHeader, receiveOneLine } from './flows'

/**
 * Training mode over its made-up store. It needs no Firebase, so it runs without the emulators;
 * going in from the real store is in `trainingReal.spec.ts`.
 */
async function openTraining(page: Page): Promise<void> {
  // A picture of the app's own, not the app: the real store is never opened here.
  await page.goto('/icons/icon-192.png')
  await page.evaluate(() => {
    sessionStorage.setItem('warehouse.training.on', 'e2e')
    localStorage.setItem('warehouse.training.leftOpen', '1')
  })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'استلام طلبية جديدة' })).toBeVisible()
}

test('receives and issues over the made-up store, and asks no server', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => {
    if (/googleapis|firebase(io|app)|:8081|:9099/.test(new URL(r.url()).host)) asked.push(r.url())
  })
  await openTraining(page)
  await expect(page.getByText('إنت في وضع التدريب')).toBeVisible()

  await receiveOneLine(page, { deliveryNo: '7100', pageNo: 4, itemName: 'مسمار قشري', qty: 5 })
  await expect(page.getByText('تدريب', { exact: true }).filter({ visible: true })).toBeVisible()
  await backHome(page)
  await page.goto('/items/TRN-04')
  await expect(page.getByText('53', { exact: true }).first()).toBeVisible() // 60 - 12 + 5

  await page.goto('/')
  await page.getByRole('link', { name: 'صرف لمندوب' }).click()
  await fillBatchHeader(page, 'مندوب تدريب 1')
  await addRequest(page, 'TRN-04', 3)
  await approveIssue(page)
  // On paper the word lies across the page.
  await page.emulateMedia({ media: 'print' })
  const mark = await page.evaluate(() => getComputedStyle(document.body, '::after').content)
  expect(mark).toContain('مش مستند رسمي')
  await page.emulateMedia({ media: null })

  await page.goto('/items/TRN-04')
  await expect(page.getByText('50', { exact: true }).first()).toBeVisible()
  expect(asked).toEqual([])
  const databases = await page.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name ?? ''),
  )
  expect(databases.filter((n) => /firestore|firebase/.test(n) || n === 'warehouse-outbox')).toEqual(
    [],
  )
})

test('has no backup, workbook rows or import', async ({ page }) => {
  await openTraining(page)
  await page.goto('/import')
  await expect(page.getByText('مش متاح في التدريب')).toBeVisible()
  await expect(page.locator('input[type="file"]')).toHaveCount(0)
  await page.goto('/exports')
  await expect(page.getByText('مش متاحين في التدريب')).toBeVisible()
  await expect(page.locator('input[type="file"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /نسخة/ })).toHaveCount(0)
})

test('leaving wipes it, and a page closed in training asks first', async ({ page, context }) => {
  await openTraining(page)
  const next = await context.newPage()
  await next.goto('/')
  await expect(next.getByRole('heading', { name: 'تفتح إيه؟' })).toBeVisible()
  await next.close()

  await page.getByRole('button', { name: 'اخرج' }).click()
  await expect(page.getByText('إنت في وضع التدريب')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveAttribute('data-training')
  const left = await page.evaluate(() => [
    Object.keys(sessionStorage).filter((k) => k.includes('training.data') || k.endsWith('.on')),
    localStorage.getItem('warehouse.training.leftOpen'),
  ])
  expect(left).toEqual([[], null])
})

test('the way back never revives the real page in a tab that is in training', async ({
  launchOptions,
  baseURL,
}) => {
  // Playwright turns the back/forward cache off; phones have it on.
  const browser = await chromium.launch({
    ...launchOptions,
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  })
  const page = await browser.newPage({ baseURL: baseURL! })
  await page.goto('/smoke')
  await page.evaluate(() => {
    Object.assign(window, { before: true })
    sessionStorage.setItem('warehouse.training.on', 'e2e')
    window.location.assign('/')
  })
  await expect(page.getByText('إنت في وضع التدريب')).toBeVisible()
  await page.goBack()
  await expect(page.locator('html')).toHaveAttribute('data-training', 'true')
  expect(await page.evaluate(() => 'before' in window)).toBe(false)
  await browser.close()
})
