import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  listDocs,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
} from './emulatorApi'
import { approveReceipt, fillLine, openLineByPage, pill, startReceipt, toReview } from './flows'
import { docNo } from '../../src/domain/itemLabel'

/**
 * A photo of the company's invoice: taken on the review of a short delivery, kept through posting and
 * a reload, shown where the missing pieces are followed, and taken along by a corrected copy.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'

/** A page as a phone's camera gives it: tall and large, with print on it. */
async function invoice(page: Page, n: number): Promise<Buffer> {
  const url = await page.evaluate((no) => {
    const canvas = document.createElement('canvas')
    canvas.width = 3000
    canvas.height = 4000
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#f4f1ea'
    ctx.fillRect(0, 0, 3000, 4000)
    ctx.fillStyle = '#222'
    ctx.direction = 'rtl'
    ctx.font = '700 130px sans-serif'
    ctx.fillText(`شركة اختبار · فاتورة INV-7 · ورقة ${no}`, 2800, 300)
    ctx.font = '60px sans-serif'
    for (let i = 0; i < 28; i += 1) {
      ctx.fillText(
        `${i + 1}   صنف تجربة رقم ${i + 1}   الكمية ${i + 2}   السعر 12.50`,
        2800,
        600 + i * 115,
      )
    }
    return canvas.toDataURL('image/jpeg', 0.9)
  }, n)
  return Buffer.from(url.split(',')[1]!, 'base64')
}

test('the invoice of a short delivery is photographed, and found again', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(90_000)
  // INVOICE_SHOTS=<dir> also saves pictures, for a look by eye.
  const shots = process.env.INVOICE_SHOTS
  const shoot = async (name: string): Promise<void> => {
    if (shots) await page.screenshot({ path: `${shots}/${name}.png` })
  }
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [{ code: 'INV-01', page: 95, nameAr: 'مسمار فاتورة', priceMinor: 1250 }])
  await signInAsOwner(page, OWNER_UID)
  await startReceipt(page, 'INV-1001')
  const card = await openLineByPage(page, 95, 'مسمار فاتورة')
  await fillLine(card, { batchNo: 'B-1', expiry: '03/2031', invoiced: 10, counted: 8 })
  await toReview(page).click()

  const box = page.getByRole('region', { name: 'صورة فاتورة الشركة' })
  await expect(box).toContainText('العدّ مختلف عن الفاتورة')
  await box.scrollIntoViewIfNeeded()
  await shoot('review-empty')
  await box.getByLabel('اختار من الصور').setInputFiles([
    { name: '1.jpg', mimeType: 'image/jpeg', buffer: await invoice(page, 1) },
    { name: '2.jpg', mimeType: 'image/jpeg', buffer: await invoice(page, 2) },
  ])
  const pages = box.getByRole('list', { name: 'ورق الفاتورة' }).getByRole('listitem')
  await expect(pages).toHaveCount(2)
  await expect(pages.locator('img')).toHaveCount(2)
  await expect(box.getByRole('alert')).toHaveCount(0)
  await box.scrollIntoViewIfNeeded()
  await shoot('review')

  await page.getByRole('button', { name: 'اكتب سبب الفرق' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'ناقص من المورد' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'حفظ السبب' }).click()
  await approveReceipt(page)
  await expect(pill(page, 'synced')).toBeVisible()
  await page.reload()
  await expect(pages.locator('img')).toHaveCount(2)

  // Where the missing pieces are followed.
  await page.goto('/reports/missing')
  await page.getByRole('button', { name: 'صورة الفاتورة' }).click()
  const sheet = page.getByRole('dialog', { name: `فاتورة ${docNo('INV-7')}` })
  const picture = sheet.getByTestId('invoice-page')
  await expect(picture).toHaveCount(2)
  await expect
    .poll(() =>
      picture.first().evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]),
    )
    .toEqual([1350, 1800])
  await page.waitForTimeout(600)
  await shoot('missing-sheet')
  const width = () => picture.first().evaluate((i) => i.getBoundingClientRect().width)
  const before = await width()
  await sheet.getByRole('button', { name: 'كبّر' }).first().click()
  expect(await width()).toBeGreaterThan(before * 2)
  await shoot('missing-zoomed')
  const download = page.waitForEvent('download')
  await sheet.getByRole('button', { name: 'نزّل الصورة' }).first().click()
  const saved = readFileSync(await (await download).path())
  expect([...saved.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]) // a JPEG
  await sheet.getByRole('button', { name: 'اقفل' }).click()

  // One page goes, on every device; the other is taken along by the corrected copy.
  await page
    .getByRole('link', { name: `إذن ${docNo('INV-1001')}` })
    .first()
    .click()
  await box.getByRole('button', { name: 'ورقة 2' }).click()
  const opened = page.getByRole('dialog')
  await opened.getByRole('button', { name: 'امسح الصورة' }).click()
  await opened.getByRole('button', { name: 'أيوه، امسحها' }).click()
  await expect(pages).toHaveCount(1)
  await page.setViewportSize({ width: 1280, height: 800 })
  await box.scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  await shoot('laptop')
  await page.getByRole('button', { name: 'إلغاء الإذن' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'استلام بالغلط' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'تأكيد إلغاء الإذن' }).click()
  await page.getByRole('button', { name: 'اعمل نسخة مصححة' }).click()
  await toReview(page).click()
  await expect(pages.locator('img')).toHaveCount(1)
  await expect(pill(page, 'failed')).toHaveCount(0)

  // A deleted draft takes its own pages; the cancelled receipt keeps the picture it lent.
  await page.getByRole('button', { name: 'ارجع للعدّ' }).click()
  await page.getByRole('button', { name: 'امسح المسودة دي' }).click()
  await page.getByRole('button', { name: 'أيوه، امسحها' }).click()
  await expect.poll(async () => (await listDocs(request, 'invoicePages')).length).toBe(1)
  expect(await listDocs(request, 'invoiceFiles')).toHaveLength(1)
  await expect(pill(page, 'failed')).toHaveCount(0)
})
