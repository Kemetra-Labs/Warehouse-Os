import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, test, type Page } from '@playwright/test'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  listDocs,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
} from './emulatorApi'
import { installFakeDetector, pill, receiveOneLine, scan } from './flows'
import { docNo } from '../../src/domain/itemLabel'

/**
 * The signed paper of a permit: its printed page carries a barcode that the app's own reader reads,
 * home asks for its photo until there is one, and the barcode opens the document again.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'

/** The printed page as a picture, and what the reader the app falls back on sees in it. */
async function printed(page: Page): Promise<{ picture: Buffer; codes: string[] }> {
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm')
  const wasmBinary = new Uint8Array(readFileSync(wasm)).buffer
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true })
  const before = page.viewportSize()!
  await page.setViewportSize({ width: 1050, height: 740 })
  await page.emulateMedia({ media: 'print' })
  const picture = await page.getByTestId('permit-paper').screenshot({ type: 'jpeg' })
  await page.emulateMedia({ media: 'screen' })
  await page.setViewportSize(before)
  const found = await readBarcodes(picture, { formats: ['Code128'] })
  return { picture, codes: found.map((r) => r.text) }
}

test('a permit is found again from its signed paper', async ({ page, request }) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(90_000)
  // SIGNED_SHOTS=<dir> also saves pictures, for a look by eye.
  const shots = process.env.SIGNED_SHOTS
  const shoot = async (name: string): Promise<void> => {
    if (shots) await page.screenshot({ path: `${shots}/${name}.png` })
  }
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [{ code: 'SGN-01', page: 96, nameAr: 'مسمار موقّع', priceMinor: 1250 }])
  await installFakeDetector(page)
  await signInAsOwner(page, OWNER_UID)
  await receiveOneLine(page, {
    deliveryNo: 'SG-1',
    pageNo: 96,
    itemName: 'مسمار موقّع',
    qty: 3,
  })
  await expect(pill(page, 'synced')).toBeVisible()

  const { picture, codes } = await printed(page)
  expect(codes).toHaveLength(1)
  expect(codes[0]).toMatch(/^W-[0-9A-Z]{8}$/)
  await expect(page.getByTestId('permit-paper')).toContainText(codes[0]!)

  // Home asks for it, and opens it on the place of its photos.
  await page.goto('/')
  const group = page.locator('details', { hasText: 'أذون من غير ورقة موقّعة' })
  await group.locator('summary').click()
  await shoot('home')
  await group.getByRole('link', { name: `استلام · إذن ${docNo('SG-1')}` }).click()
  const box = page.getByRole('region', { name: 'الورقة الموقّعة' })
  await expect(box).toBeInViewport()
  await expect(box).toContainText('بعد التوقيع صوّره')
  await shoot('empty')
  await box
    .getByLabel('اختار من الصور')
    .setInputFiles([{ name: '1.jpg', mimeType: 'image/jpeg', buffer: picture }])
  await expect(box.getByRole('listitem').locator('img')).toHaveCount(1)
  await expect(box.getByRole('alert')).toHaveCount(0)
  await shoot('photographed')
  await expect.poll(async () => (await listDocs(request, 'signedFiles')).length).toBe(1)
  await expect(pill(page, 'synced')).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'المطلوب منك النهارده' })).toBeVisible()
  await expect(group).toHaveCount(0)

  // Months later: the paper is in the hand, and the camera opens its document.
  await page.goto('/signed')
  await expect(page.getByText('كل الأذون الجديدة ليها ورقة موقّعة')).toBeVisible()
  await shoot('scan')
  await scan(page, codes[0]!, 'code_128')
  await expect(page).toHaveURL(/\/receive\/[^/]+$/)
  await expect(box.getByRole('listitem').locator('img')).toHaveCount(1)
  await box.getByRole('button', { name: 'ورقة 1' }).click()
  await expect(page.getByRole('dialog').getByTestId('invoice-page')).toBeVisible()
  await shoot('opened')
  await expect(pill(page, 'failed')).toHaveCount(0)
})
