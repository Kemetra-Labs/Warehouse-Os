import { expect, test, type Page } from '@playwright/test'
import {
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
} from './emulatorApi'
import { fillBatchHeader } from './flows'

/**
 * A photo from the device to every list, kept offline; and moving an item between categories.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'
const RUN = Date.now()
const PAGE = 20_000 + (Math.floor(RUN / 1000) % 8_000)
const letter = (i: number): string =>
  String.fromCharCode(65 + (Math.floor(RUN / 1000 / 26 ** i) % 26))
const CODE = `F${letter(1)}${letter(0)}-01`
const OTHER = `F${letter(1)}${letter(0)}-02`
const CATEGORY = `فئة صور ${RUN}`

/** A real picture, larger than what is kept, drawn in the page. */
async function picture(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 3000
    canvas.height = 2000
    const ctx = canvas.getContext('2d')!
    for (let i = 0; i < 400; i += 1) {
      ctx.fillStyle = `hsl(${i * 37} 60% 50%)`
      ctx.fillRect((i * 97) % 3000, (i * 61) % 2000, 240, 160)
    }
    return canvas.toDataURL('image/png')
  })
  return Buffer.from(url.split(',')[1]!, 'base64')
}

test('a photo is added on the card, shows in the lists, and stays offline', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(90_000)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [
    { code: CODE, page: PAGE, nameAr: 'شريحة بصورة', priceMinor: 500, category: CATEGORY },
    { code: OTHER, page: PAGE + 1, nameAr: 'شريحة تانية', priceMinor: 500, category: CATEGORY },
  ])
  await signInAsOwner(page, OWNER_UID)
  await page.getByRole('link', { name: 'الأصناف', exact: true }).click()
  // On a phone the categories open from the first filter, which then says the chosen one.
  await page.getByRole('button', { name: 'الفئات', exact: true }).click()
  const tile = page.getByRole('group', { name: 'الفئات' }).getByRole('button', { name: CATEGORY })
  await tile.click()
  const chosen = page.getByRole('button', { name: CATEGORY, exact: true })
  const rows = page.getByRole('list', { name: 'الأصناف', exact: true }).getByRole('button')
  await expect(rows).toHaveCount(2)
  await rows.filter({ hasText: CODE }).click()

  await page.getByRole('button', { name: 'ضيف صورة' }).click()
  await page
    .getByLabel('اختار من الصور')
    .setInputFiles({ name: 'plate.png', mimeType: 'image/png', buffer: await picture(page) })
  const photo = page.getByTestId('item-photo')
  await expect(photo).toBeVisible()
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
    .toEqual([1200, 800])

  await page.goBack()
  await expect(rows.filter({ hasText: CODE }).locator('img')).toBeVisible()
  await chosen.click()
  await expect(tile.locator('img')).toBeVisible()
  await page.getByRole('button', { name: 'اقفل' }).click()
  await expect(page.getByText('متزامن')).toBeVisible()

  await page.context().setOffline(true)
  await page.getByRole('button', { name: /^من غير صورة/ }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(OTHER)
  await page.context().setOffline(false)

  await chosen.click()
  await page.getByRole('link', { name: 'نظّم الفئات' }).click()
  await page.getByRole('combobox', { name: 'الفئة', exact: true }).selectOption(CATEGORY)
  await page.getByRole('checkbox', { name: new RegExp(OTHER) }).check()
  await page.getByLabel('انقل لفئة').fill(`${CATEGORY} ب`)
  await page.getByRole('button', { name: 'انقل 1 صنف' }).click()
  await expect(page.getByText('اتنقل 1 صنف')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: new RegExp(OTHER) })).toHaveCount(0)

  // The laptop's tables show it beside the name.
  await page.setViewportSize({ width: 1280, height: 800 })
  const nav = page.getByRole('navigation', { name: 'التنقل الرئيسي' })
  const search = page.getByRole('search').getByRole('combobox')
  const add = async (code: string): Promise<void> => {
    await search.fill(code)
    await expect(page.getByRole('option').filter({ hasText: code })).toBeVisible()
    await search.press('Enter')
  }
  await nav.getByRole('link', { name: 'استلام' }).click()
  await page.getByLabel('رقم الإذن').fill(`PH-${RUN}`)
  await page.getByRole('button', { name: 'ابدأ العدّ' }).click()
  await add(CODE)
  const counted = page.getByTestId('pending-line').getByLabel('اللي اتعدّ')
  await expect(counted).toBeFocused()
  for (const text of ['5', '5', 'LOT-1', '03/2031']) {
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  }
  // The next item sends the counted line to the table.
  await add(OTHER)
  await expect(page.getByTestId('saved-line').locator(`img[data-photo="${CODE}"]`)).toBeVisible()
  await page.goto('/issue')
  await fillBatchHeader(page, `مندوب ${RUN}`)
  await add(CODE)
  await add(OTHER)
  const issued = page.getByTestId('issue-item')
  await expect(issued.filter({ hasText: CODE }).locator('img')).toBeVisible()
  await expect(issued.filter({ hasText: OTHER }).locator('img')).toHaveCount(0)
})
