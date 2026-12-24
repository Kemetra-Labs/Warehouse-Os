import {
  devices,
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  findDoc,
  NEEDS_EMULATORS,
  seedItems,
  signInAsOwner,
} from './emulatorApi'
import { backHome, pill, receiveOneLine, warmLazyScreens } from './flows'

/** One item edited on both devices while they are offline (#51): asked about, never wiped. */
const OWNER_UID = 'test-owner'
const SYNC = { timeout: 60_000 }
const CODE = 'EDT-01'
const NAME = 'صنف تعديلين'

interface Device {
  readonly context: BrowserContext
  readonly page: Page
}

async function openDevice(browser: Browser): Promise<Device> {
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    permissions: ['camera'],
  })
  const page = await context.newPage()
  await signInAsOwner(page, OWNER_UID)
  return { context, page }
}

const clashes = (page: Page) => page.getByTestId('item-clashes')
const tab = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).filter({ visible: true }).first()

async function editItem(page: Page, values: Readonly<Record<string, string>>): Promise<void> {
  await page.getByRole('button', { name: new RegExp(NAME) }).click()
  await page.getByRole('link', { name: 'تعديل البيانات' }).click()
  for (const [label, value] of Object.entries(values)) await page.getByLabel(label).fill(value)
  await page.getByRole('button', { name: 'حفظ' }).click()
  await expect(page.getByRole('link', { name: 'تعديل البيانات' })).toBeVisible()
}

test.describe('one item edited on two offline devices', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(180_000)

  let phone: Device
  let laptop: Device

  test.beforeEach(async ({ browser, request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [{ code: CODE, page: 501, nameAr: NAME, priceMinor: 10_000 }])
    phone = await openDevice(browser)
    laptop = await openDevice(browser)
    for (const device of [phone, laptop]) await device.context.setOffline(true)
  })

  test.afterEach(async () => {
    await phone.context.close()
    await laptop.context.close()
  })

  const stored = async (request: Parameters<typeof findDoc>[0]) => {
    const text = JSON.stringify(await findDoc(request, 'items', 'code', CODE))
    return {
      price: /"priceMinor":\{"integerValue":"(\d+)"/.exec(text)?.[1],
      size: /"size":\{"stringValue":"([^"]*)"/.exec(text)?.[1],
      supplier: /"supplier":\{"stringValue":"([^"]*)"/.exec(text)?.[1],
    }
  }

  test('the same field asks which one stays; the other fields all arrive', async ({ request }) => {
    await editItem(phone.page, { 'السعر (جنيه)': '120', المقاس: '12' })
    await editItem(laptop.page, { 'السعر (جنيه)': '130', 'الشركة الموردة': 'شركة النور' })
    await expect(phone.page.getByTestId('item-price')).toContainText('120')
    await expect(pill(phone.page, 'offline')).toContainText('مستنية')

    await phone.context.setOffline(false)
    await expect(pill(phone.page, 'synced')).toBeVisible(SYNC)
    await expect.poll(() => stored(request), SYNC).toMatchObject({ price: '12000', size: '12' })

    await laptop.context.setOffline(false)
    const panel = clashes(laptop.page)
    await expect(panel).toContainText('130', SYNC)
    await expect(panel).toContainText('120')
    await expect(laptop.page.locator('button[data-kind="unreadable"]').first()).toBeVisible()
    // Nothing was written over, and what did not clash arrived.
    await expect
      .poll(() => stored(request), SYNC)
      .toEqual({ price: '12000', size: '12', supplier: 'شركة النور' })
    await expect(clashes(phone.page)).toHaveCount(0)

    // It is still there after the app is closed and opened, on home too.
    await laptop.page.goto('/')
    await expect(clashes(laptop.page)).toBeVisible(SYNC)
    await clashes(laptop.page).getByRole('button', { name: 'خلّي اللي كتبته' }).click()
    await expect(clashes(laptop.page)).toHaveCount(0, SYNC)
    await expect.poll(() => stored(request), SYNC).toMatchObject({ price: '13000', size: '12' })
    await expect(phone.page.getByTestId('item-price')).toContainText('130', SYNC)
    await expect(pill(laptop.page, 'synced')).toBeVisible(SYNC)
  })

  test('a price typed after an offline receipt stays in use once both arrive', async () => {
    const { page, context } = phone
    await context.setOffline(false)
    await warmLazyScreens(page)
    await context.setOffline(true)
    await receiveOneLine(page, { deliveryNo: 'EDT-1', pageNo: 501, itemName: NAME, qty: 6 })
    await backHome(page)
    await tab(page, 'الأصناف').click()
    await editItem(page, { 'السعر (جنيه)': '130' })
    await expect(page.getByTestId('item-price')).toContainText('130')
    // Long enough offline that the edit is stamped with when it was typed, not when it arrived.
    await page.waitForTimeout(11_000)
    await context.setOffline(false)
    await expect(pill(page, 'synced')).toBeVisible(SYNC)
    await laptop.context.setOffline(false)
    await laptop.page.goto(`/items/${CODE}`)
    await expect(laptop.page.getByTestId('item-balance')).toHaveText('6', SYNC)
    await expect(laptop.page.getByTestId('item-price')).toContainText('130', SYNC)
    await expect(page.getByTestId('item-price')).toContainText('130')
  })

  test('two new items under one code: the second is kept, and gets a code of its own', async ({
    request,
  }) => {
    const create = async (page: Page, name: string): Promise<void> => {
      await tab(page, 'الأصناف').click()
      await page.locator('a[href="/items/new"]').filter({ visible: true }).first().click()
      await page.getByLabel('الاسم بالعربي').fill(name)
      await page.getByLabel('الفئة').fill('فئة اختبار')
      await expect(page.getByLabel('الكود', { exact: true })).toHaveValue('EDT-02')
      await page.getByRole('button', { name: 'حفظ' }).click()
      await expect(page.getByRole('heading', { name })).toBeVisible()
    }
    await create(phone.page, 'مسمار الموبايل')
    await create(laptop.page, 'شريحة اللابتوب')

    await phone.context.setOffline(false)
    await expect(pill(phone.page, 'synced')).toBeVisible(SYNC)
    await laptop.context.setOffline(false)
    await expect(clashes(laptop.page)).toContainText('شريحة اللابتوب', SYNC)
    await expect(laptop.page.getByRole('heading', { name: 'مسمار الموبايل' })).toBeVisible()
    await clashes(laptop.page)
      .getByRole('button', { name: /سجّل صنفي بكود/ })
      .click()
    await expect(clashes(laptop.page)).toHaveCount(0)
    const codeOf = async (name: string) =>
      JSON.stringify(await findDoc(request, 'items', 'nameAr', name))
    await expect.poll(() => codeOf('شريحة اللابتوب'), SYNC).toContain('"EDT-03"')
    expect(await codeOf('مسمار الموبايل')).toContain('"EDT-02"')
  })
})
