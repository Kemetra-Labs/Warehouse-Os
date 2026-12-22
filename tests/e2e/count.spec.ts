import { devices, expect, test, type Page } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  getDocFields,
  intOf,
  movementsOf,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  waitForEntry,
} from './emulatorApi'
import { postedSeal } from './flows'

/** The stock count (الجرد): count, leave, come back, review, post, and take it back. */
const OWNER_UID = 'test-owner'

const field = (page: Page, name: string) => page.getByLabel(`العدد الفعلي: ${name}`)

test.describe('stock count', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test('counts two items of three, settles the one that differs, and cancels', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    const items = [
      { code: 'CNT-01', page: 501, nameAr: 'صنف ناقص', priceMinor: 1_000 },
      { code: 'CNT-02', page: 502, nameAr: 'صنف مظبوط', priceMinor: 2_000 },
      { code: 'CNT-03', page: 503, nameAr: 'صنف منسي', priceMinor: 3_000 },
    ]
    await seedItems(request, items)
    await seedStock(
      request,
      items.map((i) => ({
        id: `stock-${i.code}`,
        itemCode: i.code,
        qty: 10,
        batchNo: 'C1',
        expiry: '2031-01',
        priceMinor: i.priceMinor,
      })),
    )
    await signInAsOwner(page, OWNER_UID)

    await page.goto('/count')
    await page.getByRole('button', { name: 'ابدأ الجرد' }).click()
    await expect(page.getByTestId('count-progress')).toContainText('من 3')
    await field(page, 'صنف ناقص').fill('8')
    await field(page, 'صنف ناقص').press('Enter')
    await expect(field(page, 'صنف مظبوط')).toBeFocused()

    // Leaving keeps what was counted, and home offers to go on.
    await page.getByRole('button', { name: 'خروج' }).click()
    await page.getByRole('list', { name: 'جرد مفتوح' }).getByRole('link').click()
    await expect(field(page, 'صنف ناقص')).toHaveValue('8')
    await field(page, 'صنف مظبوط').fill('1x')
    await page.getByRole('button', { name: 'راجع الفروق' }).click()
    await expect(page.getByRole('alert')).toContainText('عدد مش صحيح')
    await field(page, 'صنف مظبوط').fill('10')

    await page.getByRole('button', { name: 'راجع الفروق' }).click()
    await expect(page.getByTestId('uncounted')).toContainText('1 صنف')
    const diffs = page.getByRole('list', { name: 'الفروق' }).getByRole('listitem')
    await expect(diffs).toHaveCount(1)
    await diffs.getByLabel(/سبب الفرق/).selectOption('تالف')
    await page.getByRole('button', { name: 'اعتماد', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'أيوه، اعتمد الجرد' }).click()
    await expect(postedSeal(page)).toBeVisible()

    const entry = await waitForEntry(request, 'kind', 'count')
    const movements = movementsOf(entry)
    expect(movements).toHaveLength(1)
    expect(intOf(movements[0]?.qty)).toBe(-2)

    await page.goto('/items/CNT-01')
    await expect(page.getByText('تالف').first()).toBeVisible()
    await page.goBack()

    await page.getByRole('button', { name: 'إلغاء الجرد' }).click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: 'العدّ كان غلط' }).click()
    await sheet.getByRole('button', { name: 'تأكيد إلغاء الجرد' }).click()
    await expect(page.getByTestId('cancelled-note')).toBeVisible()
    expect(await waitForEntry(request, 'kind', 'cancel')).not.toBeNull()
  })

  test('two devices count one draft, one of them offline, and neither loses its items', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000)
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    const items = [
      { code: 'CNT-01', page: 501, nameAr: 'صنف الموبايل', priceMinor: 1_000 },
      { code: 'CNT-02', page: 502, nameAr: 'صنف اللابتوب', priceMinor: 2_000 },
    ]
    const stock = (code: string, id: string, qty: number) => ({
      id,
      itemCode: code,
      qty,
      batchNo: 'C1',
      expiry: '2031-01',
      priceMinor: 1_000,
    })
    await seedItems(request, items)
    await seedStock(request, [stock('CNT-01', 's1', 10), stock('CNT-02', 's2', 10)])
    const open = async () => {
      const context = await browser.newContext({ ...devices['Pixel 7'] })
      const page = await context.newPage()
      await signInAsOwner(page, OWNER_UID)
      await page.goto('/count')
      return { context, page }
    }
    const phone = await open()
    const laptop = await open()
    await phone.page.getByRole('button', { name: 'ابدأ الجرد' }).click()
    await field(phone.page, 'صنف الموبايل').fill('1')
    const resume = laptop.page.getByRole('list', { name: 'جرد مفتوح' }).getByRole('link')
    await resume.click({ timeout: 30_000 })
    await expect(field(laptop.page, 'صنف الموبايل')).toHaveValue('1')
    const id = new URL(laptop.page.url()).pathname.split('/').pop() ?? ''

    // The laptop counts both offline and leaves; then the phone counts its own item again.
    await laptop.context.setOffline(true)
    await field(laptop.page, 'صنف اللابتوب').fill('10')
    await field(laptop.page, 'صنف الموبايل').fill('4')
    await laptop.page.getByRole('button', { name: 'خروج' }).click()
    await field(phone.page, 'صنف الموبايل').fill('10')
    await phone.page.getByRole('button', { name: 'خروج' }).click()
    // The latest count of each item, as the app reads the parts of both devices.
    const saved = async () => {
      const parts = (await getDocFields(request, `drafts/${id}`))?.lines?.mapValue?.fields ?? {}
      const lines = Object.values(parts).flatMap((p) => Object.values(p.mapValue?.fields ?? {}))
      return lines
        .map((l) => l.mapValue?.fields)
        .map((f) => `${f?.itemCode?.stringValue}=${intOf(f?.countedQty)}`)
        .sort()
    }
    await expect.poll(saved, { timeout: 30_000 }).toEqual(['CNT-01=10'])
    await laptop.context.setOffline(false)
    await expect.poll(saved, { timeout: 60_000 }).toEqual(['CNT-01=10', 'CNT-01=4', 'CNT-02=10'])

    // A receipt from before the count arrives late: the item is held against the new balance.
    await phone.page.getByRole('list', { name: 'جرد مفتوح' }).getByRole('link').click()
    await phone.page.getByRole('button', { name: 'راجع الفروق' }).click()
    await expect(phone.page.getByText('كل اللي اتعدّ مطابق للدفتر.')).toBeVisible()
    await seedStock(request, [stock('CNT-02', 's3', 5)])
    const row = phone.page.getByRole('list', { name: 'الفروق' }).getByRole('listitem')
    await row.getByRole('button', { name: 'الحركة كانت قبل العدّ' }).click({ timeout: 30_000 })
    await expect(row.locator('strong')).toContainText('5')
    await expect(phone.page.getByTestId('moved')).toBeHidden()

    // Deleted on one device while it is open on the other: it does not come back.
    await resume.click({ timeout: 30_000 })
    await expect(field(laptop.page, 'صنف اللابتوب')).toBeVisible()
    await phone.page.getByRole('button', { name: 'ارجع للعدّ' }).click()
    await phone.page.getByRole('button', { name: 'امسح الجرد ده' }).click()
    await phone.page.getByRole('button', { name: 'أيوه، امسحه' }).click()
    await expect(laptop.page.getByRole('alert')).toContainText('مش مفتوح', { timeout: 30_000 })
    await laptop.page.getByRole('link', { name: 'ارجع للجرد' }).click()
    await expect(laptop.page.getByRole('button', { name: 'ابدأ الجرد' })).toBeVisible()
    expect(await getDocFields(request, `drafts/${id}`)).toBeNull()
    await phone.context.close()
    await laptop.context.close()
  })

  test('what a phone counted offline is offered again when the count was posted without it', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000)
    await clearStore(request)
    await ensureOwnerAccount(request, OWNER_UID)
    await seedItems(request, [
      { code: 'CNT-01', page: 501, nameAr: 'صنف أول', priceMinor: 1_000 },
      { code: 'CNT-02', page: 502, nameAr: 'صنف تاني', priceMinor: 2_000 },
    ])
    const open = async () => {
      const context = await browser.newContext({ ...devices['Pixel 7'] })
      const page = await context.newPage()
      await signInAsOwner(page, OWNER_UID)
      await page.goto('/count')
      return { context, page }
    }
    const first = await open()
    const second = await open()
    await first.page.getByRole('button', { name: 'ابدأ الجرد' }).click()
    await field(first.page, 'صنف أول').fill('3')
    const resume = second.page.getByRole('list', { name: 'جرد مفتوح' }).getByRole('link')
    await resume.click({ timeout: 30_000 })
    await expect(field(second.page, 'صنف أول')).toHaveValue('3')

    await second.context.setOffline(true)
    await field(second.page, 'صنف تاني').fill('7')
    await first.page.getByRole('button', { name: 'راجع الفروق' }).click()
    await first.page.getByRole('button', { name: 'اعتماد', exact: true }).click()
    await first.page.getByRole('button', { name: 'أيوه، اعتمد الجرد' }).click()
    await expect(postedSeal(first.page)).toBeVisible()
    await waitForEntry(request, 'kind', 'count')

    await second.context.setOffline(false)
    const held = second.page.getByTestId('held-count')
    await expect(held).toContainText('1 صنف', { timeout: 60_000 })
    await held.getByRole('button', { name: 'ابدأ جرد جديد بيهم' }).click()
    await expect(field(second.page, 'صنف تاني')).toHaveValue('7')
    await expect(field(second.page, 'صنف أول')).toHaveValue('')
    await first.context.close()
    await second.context.close()
  })
})
