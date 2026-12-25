import { expect, test, type Page } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  listDocs,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import { approveReceipt, backHome, fillLine, openLineByPage, startReceipt, toReview } from './flows'

/**
 * The backup in a folder: chosen once, saved by itself when the app opens again, with the photos of
 * the invoice and of the signed paper beside it; then the database is lost, and all come back. The browser's own private folder
 * stands for the one a person picks: a real handle, kept and written the same way.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'

async function usePrivateFolder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.assign(window, {
      showDirectoryPicker: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('نسخ', { create: true }),
    })
  })
}

interface Saved {
  readonly name: string
  readonly base64: string
}

/** Every file in the folder and the one inside it. */
const filesIn = (page: Page): Promise<Saved[]> =>
  page.evaluate(async () => {
    const out: { name: string; base64: string }[] = []
    type Listed = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> }
    const walk = async (dir: FileSystemDirectoryHandle): Promise<void> => {
      for await (const handle of (dir as Listed).values()) {
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle)
        else {
          const file = await (handle as FileSystemFileHandle).getFile()
          let text = ''
          for (const b of new Uint8Array(await file.arrayBuffer())) text += String.fromCharCode(b)
          out.push({ name: file.name, base64: btoa(text) })
        }
      }
    }
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('نسخ'))
    return out
  })

test('a folder chosen once gets a backup at each opening, and gives everything back', async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(120_000)
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedItems(request, [
    { code: 'FLD-01', page: 402, nameAr: 'صنف الفولدر', priceMinor: 1_500 },
  ])
  await usePrivateFolder(page)
  await signInAsOwner(page, OWNER_UID)
  await startReceipt(page, 'FLD-1')
  const card = await openLineByPage(page, 402, 'صنف الفولدر')
  await fillLine(card, { batchNo: 'B-1', expiry: '03/2031', invoiced: 7, counted: 7 })
  await toReview(page).click()
  const picture = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 300
    canvas.height = 400
    canvas.getContext('2d')!.fillRect(20, 20, 100, 100)
    return canvas.toDataURL('image/jpeg').split(',')[1]!
  })
  const box = page.getByRole('region', { name: 'صورة فاتورة الشركة' })
  await box
    .getByLabel('اختار من الصور')
    .setInputFiles([
      { name: '1.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(picture, 'base64') },
    ])
  await expect(box.locator('img')).toHaveCount(1)
  await approveReceipt(page)
  await waitForEntry(request, 'receipt.deliveryNo', 'FLD-1')
  const signed = page.getByRole('region', { name: 'الورقة الموقّعة' })
  await signed
    .getByLabel('اختار من الصور')
    .setInputFiles([
      { name: '2.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(picture, 'base64') },
    ])
  await expect(signed.locator('img')).toHaveCount(1)
  await expect.poll(async () => (await listDocs(request, 'signedFiles')).length).toBe(1)
  await backHome(page)

  await page.goto('/exports')
  await page.getByRole('button', { name: 'اختار الفولدر' }).click()
  const status = page.getByTestId('folder-status')
  await expect(status).toContainText('المحفوظة: 2', { timeout: 20_000 })
  if (process.env.FOLDER_SHOTS) {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.getByRole('region', { name: 'نسخة تلقائية في فولدر' }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.FOLDER_SHOTS}/card.png` })
  }
  const first = await filesIn(page)
  expect(first.map((f) => f.name).sort()).toEqual([
    expect.stringMatching(/^استلام · إذن FLD-1 .*ورقة 1 [\w-]+\.jpg$/),
    expect.stringMatching(/^شركة اختبار فاتورة INV-7 ورقة 1 [\w-]+\.jpg$/),
    expect.stringMatching(/^نسخة-احتياطية-[\d-]+\.xlsx$/),
  ])

  // Opened again: nothing is pressed, and today's file is written anew.
  const workbook = (list: Saved[]) => list.find((f) => f.name.endsWith('.xlsx'))!
  await page.goto('/')
  await expect
    .poll(async () => workbook(await filesIn(page)).base64 !== workbook(first).base64, {
      timeout: 20_000,
    })
    .toBe(true)
  const saved = await filesIn(page)
  expect(saved).toHaveLength(3)
  await expect(page.getByTestId('folder-notice')).toHaveCount(0)
  await page.close()

  // The database is lost. A new device restores the workbook, and the photo from the folder.
  await clearStore(request)
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const dir = testInfo.outputPath('folder')
  mkdirSync(dir)
  for (const f of saved) writeFileSync(`${dir}/${f.name}`, Buffer.from(f.base64, 'base64'))
  const context = await browser.newContext()
  const fresh = await context.newPage()
  await signInAsOwner(fresh, OWNER_UID)
  await fresh.goto('/exports')
  await fresh.getByLabel('ملف النسخة الاحتياطية').setInputFiles(`${dir}/${workbook(saved).name}`)
  await expect(fresh.getByTestId('restore-pictures')).toContainText('اختار فولدر النسخ عشان ترجع')
  await fresh.getByLabel('فولدر النسخ').setInputFiles(dir)
  await expect(fresh.getByTestId('restore-pictures')).toContainText('هترجع 1')
  await fresh.getByRole('button', { name: 'استعد دلوقتي' }).click()
  await expect(fresh.getByTestId('restore-done')).toContainText(
    '1 صورة فاتورة و1 صورة ورقة موقّعة',
    {
      timeout: 30_000,
    },
  )
  expect(await listDocs(request, 'invoicePages')).toHaveLength(1)
  const [file] = await listDocs(request, 'invoiceFiles')
  expect(file?.fields.image?.stringValue).toContain('data:image/jpeg;base64,')
  const entry = await waitForEntry(request, 'receipt.deliveryNo', 'FLD-1')
  await fresh.goto(`/receive/${entry.name.split('/').pop()}`)
  await expect(
    fresh.getByRole('region', { name: 'صورة فاتورة الشركة' }).locator('img'),
  ).toHaveCount(1)
  await expect(fresh.getByRole('region', { name: 'الورقة الموقّعة' }).locator('img')).toHaveCount(1)
  await context.close()
})
