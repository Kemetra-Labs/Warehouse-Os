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
  intOf,
  movementsOf,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import {
  approveIssue,
  approveReceipt,
  backHome,
  field,
  fillLine,
  openLineByPage,
  pill,
  receiveOneLine,
  startIssue,
  startReceipt,
  toReview,
  warmLazyScreens,
} from './flows'
import { docNo } from '../../src/domain/itemLabel'

/**
 * Working offline on two devices (US7): a phone and a laptop, each its own browser context, signed
 * in as the same owner. Offline blocks the dev server too, so each device first opens the lazy
 * screens while online, and offline it only moves with in-app links: no `goto`, no reload.
 */
const OWNER_UID = 'test-owner'
const SYNC = { timeout: 60_000 }

interface Device {
  readonly context: BrowserContext
  readonly page: Page
}

async function openDevice(browser: Browser): Promise<Device> {
  const context = await browser.newContext({ ...devices['Pixel 7'], permissions: ['camera'] })
  const page = await context.newPage()
  await signInAsOwner(page, OWNER_UID)
  await warmLazyScreens(page)
  return { context, page }
}

const row = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(name) })

test.describe('two devices, offline and back', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.setTimeout(180_000)

  let phone: Device
  let laptop: Device

  test.beforeEach(async ({ browser, request }) => {
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'SYN-01', page: 301, nameAr: 'صنف مزامنة استلام', priceMinor: 1_000 },
      { code: 'SYN-02', page: 302, nameAr: 'صنف مزامنة صرف', priceMinor: 2_000 },
    ])
    await seedStock(request, [
      {
        id: 'stock-SYN-02',
        itemCode: 'SYN-02',
        qty: 5,
        batchNo: 'S2',
        expiry: '2031-01',
        priceMinor: 2_000,
      },
    ])
    phone = await openDevice(browser)
    laptop = await openDevice(browser)
  })

  test.afterEach(async () => {
    await phone.context.close()
    await laptop.context.close()
  })

  test('work done offline waits, then reaches the server and the other device', async ({
    request,
  }) => {
    await phone.context.setOffline(true)
    await receiveOneLine(phone.page, {
      deliveryNo: 'SYNC-1',
      pageNo: 301,
      itemName: 'صنف مزامنة استلام',
      qty: 6,
    })
    await backHome(phone.page)
    await startIssue(phone.page, 'مندوب المزامنة', 'SYN-02', 4)
    await approveIssue(phone.page)
    await expect(pill(phone.page, 'offline')).toContainText('مستنية')
    expect(await findDoc(request, 'entries', 'receipt.deliveryNo', 'SYNC-1')).toBeNull()

    await phone.context.setOffline(false)
    await expect(pill(phone.page, 'synced')).toBeVisible(SYNC)
    await waitForEntry(request, 'receipt.deliveryNo', 'SYNC-1')
    await waitForEntry(request, 'issue.rep', 'مندوب المزامنة')

    const received = row(laptop.page, 'صنف مزامنة استلام')
    await expect(received.getByLabel('الرصيد 6', { exact: true })).toBeVisible(SYNC)
    await expect(received).toHaveAttribute('data-changed', 'true')
    await expect(
      row(laptop.page, 'صنف مزامنة صرف').getByLabel('الرصيد 1', { exact: true }),
    ).toBeVisible(SYNC)
  })

  test('both issue the same item offline: it goes below zero and is flagged on both', async () => {
    await phone.context.setOffline(true)
    await laptop.context.setOffline(true)
    await startIssue(phone.page, 'مندوب الموبايل', 'SYN-02', 4)
    await approveIssue(phone.page)
    await startIssue(laptop.page, 'مندوب اللابتوب', 'SYN-02', 4)
    await approveIssue(laptop.page)

    for (const device of [phone, laptop]) {
      await device.context.setOffline(false)
      await expect(pill(device.page, 'synced')).toBeVisible(SYNC)
      await backHome(device.page)
    }
    for (const device of [phone, laptop]) {
      // 5 - 4 - 4: a pending settlement, and the number both batches took is called out.
      const item = row(device.page, 'صنف مزامنة صرف')
      await expect(item.getByLabel('الرصيد -3', { exact: true })).toBeVisible(SYNC)
      await expect(item).toContainText('تسوية معلّقة')
      await expect(device.page.getByTestId('duplicate-numbers')).toBeVisible(SYNC)
    }
  })

  test('one paper posted from both offline: home tells both devices, until one is cancelled', async () => {
    const paper = { deliveryNo: 'SYNC-3', pageNo: 301, itemName: 'صنف مزامنة استلام', qty: 6 }
    for (const device of [phone, laptop]) await device.context.setOffline(true)
    for (const device of [phone, laptop]) await receiveOneLine(device.page, paper)
    for (const device of [phone, laptop]) {
      await device.context.setOffline(false)
      await expect(pill(device.page, 'synced')).toBeVisible(SYNC)
      await backHome(device.page)
    }
    for (const device of [phone, laptop]) {
      const warning = device.page.getByTestId('repeated-deliveries')
      await expect(warning.getByRole('link')).toHaveCount(2, SYNC)
      const item = row(device.page, 'صنف مزامنة استلام')
      await expect(item.getByLabel('الرصيد 12', { exact: true })).toBeVisible(SYNC)
    }
    await phone.page.getByTestId('repeated-deliveries').getByRole('link').last().click()
    await phone.page.getByRole('button', { name: 'إلغاء الإذن' }).click()
    const sheet = phone.page.getByRole('dialog')
    await sheet.getByRole('textbox').fill('متسجّل مرتين')
    await sheet.getByRole('button', { name: 'تأكيد إلغاء الإذن' }).click()
    await expect(phone.page.getByTestId('cancelled-note')).toBeVisible()
    await expect(laptop.page.getByTestId('repeated-deliveries')).toHaveCount(0, SYNC)
  })

  test('one draft posted from both with other counts: the second is told, not counted', async ({
    request,
  }) => {
    // The phone starts the receipt; its draft reaches the laptop.
    await startReceipt(phone.page, 'SYNC-2')
    const card = await openLineByPage(phone.page, 301, 'صنف مزامنة استلام')
    await fillLine(card, { batchNo: 'S1', expiry: '03/2031', invoiced: 6, counted: 6 })
    await toReview(phone.page).click()
    await laptop.page.getByRole('link', { name: `إذن ${docNo('SYNC-2')} · سطر واحد` }).click(SYNC)
    await expect(laptop.page.getByTestId('saved-line')).toHaveCount(1)

    // Offline, the laptop counts 5 of 5. The phone posts its 6, and that is the one that counts.
    await laptop.context.setOffline(true)
    const line = laptop.page.getByTestId('saved-line')
    await line.getByRole('button').first().click()
    await field(line, 'الكمية في الفاتورة').fill('5')
    await field(line, 'اللي اتعدّ').fill('5')
    await toReview(laptop.page).click()
    await approveReceipt(laptop.page)
    await approveReceipt(phone.page)
    const held = await waitForEntry(request, 'receipt.deliveryNo', 'SYNC-2')
    expect(movementsOf(held).map((m) => intOf(m.qty))).toEqual([6])

    await laptop.context.setOffline(false)
    await expect(pill(laptop.page, 'failed')).toBeVisible(SYNC)
    await pill(laptop.page, 'failed').click()
    await expect(laptop.page.getByText('اتعتمد من جهاز تاني بأرقام مختلفة')).toBeVisible()
    const reviewed = 'تمام، راجعت'
    await laptop.page.getByRole('list').getByRole('button', { name: reviewed }).click()
    // The laptop's last autosave of the draft is refused as well, and has its own notice.
    const notice = laptop.page.getByRole('alert').getByRole('button', { name: reviewed })
    if (await notice.isVisible()) await notice.click()
    await expect(laptop.page.locator('[data-status="reviewed"]')).toBeVisible()
    await expect(pill(laptop.page, 'synced')).toBeVisible(SYNC)
    await laptop.page.goto('/items/SYN-01')
    await expect(laptop.page.getByTestId('item-balance')).toHaveText('6')
  })
})
