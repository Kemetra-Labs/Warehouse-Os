import { expect, test, type Page } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedItems,
  seedStock,
  signInAsOwner,
  type SeedItem,
  type SeedStock,
} from './emulatorApi'
import {
  addRequest,
  approveReceipt,
  currentStep,
  field,
  fillBatchHeader,
  receiveOneLine,
  toReview,
} from './flows'

/**
 * No horizontal overflow at phone width (T093), end to end. Every main route, and the screens
 * that only exist mid-flow (a receipt being counted, a sealed receipt, an issue batch with a
 * short item, the substitute sheet), is opened at the Pixel 7 size (412 px) with items whose
 * names are long and contain unbreakable tokens (sizes like `2.5x30x120`, long codes).
 *
 * Each screen must pass two checks:
 *   1. `document.documentElement.scrollWidth <= clientWidth` (the page does not scroll sideways);
 *   2. no element's box reaches past either edge of the viewport. In RTL the overflow runs off
 *      the left edge, so this check also names the element that caused it.
 * The sealed receipt page is a task screen, so it has no navigation; back on home, a click on
 * the bottom bar must land on the bar (content stacked over it would take the click). The +
 * sheet is measured too, and a wide screen must show the side rail instead of the bottom bar.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'
const PHONE_WIDTH = 412

const PREFIX = Array.from({ length: 3 }, (_, i) =>
  String.fromCharCode(65 + (Math.floor(Date.now() / 26 ** i) % 26)),
).join('')
const RUN = String(Date.now())
const code = (n: number): string => `${PREFIX}-7${n}`
/** Typed page numbers are at most four digits and must be unique to the run. */
const PAGE_BASE = 1_000 + (Math.floor(Date.now() / 1000) % 8_000)

const LONG_TOKEN = 'DHS/DCS-LCP-4.5-VA-2.5x30x120-TITANIUM-LOCKING'
/** No hyphen, slash or space: the browser has no place to break it. */
const UNBREAKABLE = 'DHS_DCS_LCP_4.5_VA_2.5x30x120_TITANIUM_LOCKING_PLATE'
const NAME_RECEIVE = `شريحة تثبيت عظم الفخذ الأمامية الجانبية للكبار ${UNBREAKABLE} ${RUN}`
const NAME_SHORT = `مسمار نخاعي ديناميكي طويل للغاية مع براغي التثبيت ${LONG_TOKEN}-S ${RUN}`
const NAME_SUBSTITUTE = `مسمار نخاعي ديناميكي بديل طويل للغاية ${LONG_TOKEN}-B ${RUN}`
const NAME_BELOW = `سلك تثبيت رصيده تحت الصفر ${UNBREAKABLE} ${RUN}`
const CATEGORY = `فئة بتسمية طويلة جدا للاختبار الأخير ${RUN}`
const LONG_BATCH = `LOT-${RUN}-AAAAAAAAAAAAAAAAAAAA`

const ITEMS: readonly SeedItem[] = [
  { code: code(1), page: PAGE_BASE + 1, nameAr: NAME_RECEIVE, priceMinor: 289_570 },
  {
    code: code(2),
    page: PAGE_BASE + 2,
    nameAr: NAME_SHORT,
    priceMinor: 289_570,
    category: CATEGORY,
  },
  {
    code: code(3),
    page: PAGE_BASE + 3,
    nameAr: NAME_SUBSTITUTE,
    priceMinor: 289_570,
    category: CATEGORY,
  },
  { code: code(4), page: PAGE_BASE + 4, nameAr: NAME_BELOW, priceMinor: 289_570 },
]
const STOCK: readonly SeedStock[] = [
  {
    id: `e2e-${RUN}-1`,
    itemCode: code(2),
    qty: 4,
    batchNo: LONG_BATCH,
    expiry: '2029-01',
    priceMinor: 289_570,
  },
  {
    id: `e2e-${RUN}-2`,
    itemCode: code(3),
    qty: 9,
    batchNo: LONG_BATCH,
    expiry: '2029-01',
    priceMinor: 289_570,
  },
  {
    id: `e2e-${RUN}-3`,
    itemCode: code(4),
    qty: -2,
    batchNo: LONG_BATCH,
    expiry: '2029-01',
    priceMinor: 289_570,
    type: 'تسوية',
    reason: UNBREAKABLE,
  },
  {
    id: `e2e-${RUN}-4`,
    itemCode: code(3),
    qty: 1,
    batchNo: LONG_BATCH,
    expiry: '2029-01',
    priceMinor: 1_289_570,
    businessDate: '2026-10-12',
    supplier: UNBREAKABLE,
  },
]

interface Offender {
  readonly tag: string
  readonly cls: string
  readonly text: string
  readonly left: number
  readonly right: number
}

interface Measure {
  readonly scrollWidth: number
  readonly clientWidth: number
  readonly offenders: readonly Offender[]
}

/** The page width, and every visible element whose box leaves the viewport sideways. */
async function measure(page: Page): Promise<Measure> {
  return page.evaluate(() => {
    const doc = document.documentElement
    // Back to the start edge (the right one in RTL), so the boxes below are not shifted by a scroll.
    window.scrollTo(0, window.scrollY)
    const width = doc.clientWidth
    const out = new Set<Element>()
    const inScroller = (el: Element): boolean => {
      const parent = el.parentElement
      if (!parent || parent === document.body) return false
      return /auto|scroll/.test(getComputedStyle(parent).overflowX) || inScroller(parent)
    }
    for (const el of document.body.querySelectorAll('*')) {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      // The screen-reader-only captions are clipped to 1 px on purpose.
      if (getComputedStyle(el).clipPath !== 'none') continue
      // A row that scrolls sideways by itself (the filter chips) may hold more than it shows.
      if (inScroller(el)) continue
      if (box.left < -1 || box.right > width + 1) out.add(el)
    }
    // Report the innermost elements only: every ancestor of a culprit overflows with it.
    const offenders: Offender[] = [...out]
      .filter((el) => ![...el.children].some((child) => out.has(child)))
      .map((el) => {
        const box = el.getBoundingClientRect()
        return {
          tag: el.tagName.toLowerCase(),
          cls: String(el.getAttribute('class') ?? '').slice(0, 60),
          text: (el.textContent ?? '').trim().slice(0, 40),
          left: Math.round(box.left),
          right: Math.round(box.right),
        }
      })
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: width,
      offenders: offenders.sort((a, b) => b.right - b.left - (a.right - a.left)).slice(0, 10),
    }
  })
}

async function expectNoOverflow(page: Page, screen: string): Promise<void> {
  // Let the open screen settle: the stamp, the sheets and the lazy chunks finish within this.
  await page.waitForTimeout(600)
  // LAYOUT_SHOTS=<dir> also saves a picture of each screen, for a look by eye.
  const shots = process.env.LAYOUT_SHOTS
  if (shots) await page.screenshot({ path: `${shots}/${screen.replace(/\W+/g, '-')}.png` })
  const m = await measure(page)
  expect(page.viewportSize()?.width, 'the Pixel 7 project is 412 px wide').toBe(PHONE_WIDTH)
  // Soft: one run lists every screen that overflows, not only the first.
  expect
    .soft(
      m.offenders,
      `${screen}: elements outside the viewport (scrollWidth ${m.scrollWidth}, clientWidth ${m.clientWidth})`,
    )
    .toEqual([])
  expect
    .soft(m.scrollWidth, `${screen}: the page scrolls sideways`)
    .toBeLessThanOrEqual(m.clientWidth)
}

async function visit(page: Page, path: string, screen: string): Promise<void> {
  await page.goto(path)
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
  // The failure box has a heading too.
  await expect(page.getByText('الشاشة دي ما فتحتش'), `${screen}: did not open`).toHaveCount(0)
  await expectNoOverflow(page, screen)
}

test.describe('no horizontal overflow at 412 px', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(!EMULATORS, NEEDS_EMULATORS)

  test.beforeAll(async ({ request }) => {
    await ensureOwnerAccount(request, OWNER_UID)
    // An earlier spec's open count would hide today's short count.
    await clearStore(request)
    await seedItems(request, ITEMS)
    await seedStock(request, STOCK)
  })

  test('the main routes', async ({ page }) => {
    test.setTimeout(180_000)
    await signInAsOwner(page, OWNER_UID)
    await expectNoOverflow(page, 'home')

    await visit(page, '/items', 'items')
    await visit(page, `/items/${code(2)}`, 'item card')
    await visit(page, `/items/${code(2)}/edit`, 'item edit')
    await visit(page, `/items/${code(2)}/adjust`, 'adjust')
    await visit(page, `/items/${code(4)}/adjust`, 'below zero')
    await page.getByLabel('حاجة تانية أو مش عارف، هعدّ الرف').check()
    await page.getByLabel(/موجود على الرف كام/).fill('3')
    await expect(page.getByTestId('adjust-preview')).toContainText('الرصيد بعد الحركة')
    await expectNoOverflow(page, 'below zero, counting')
    await visit(page, '/items/new', 'new item')
    await visit(page, '/items/categories', 'categories')
    await visit(page, '/items/locations', 'locations')
    await visit(page, '/documents', 'documents')
    await visit(page, '/movements', 'movements')
    await visit(page, '/more', 'more')
    await visit(page, '/reports/day', 'end of day')
    await visit(page, '/reports/monthly', 'monthly report')
    await visit(page, '/reports/month-end', 'month-end file')
    await visit(page, '/reports/handover', 'custody handover')
    await visit(page, '/reports/reorder?budget=1', 'reorder list with a budget')
    await visit(page, '/reports/reorder', 'reorder list')
    await page.getByRole('button', { name: 'سجّل اللي اتطلب' }).click()
    await expectNoOverflow(page, 'what was ordered')
    await page.getByRole('button', { name: /في الطريق$/ }).click()
    await page.getByRole('button', { name: `عدّل طلب ${NAME_BELOW}` }).click()
    await expectNoOverflow(page, 'edit an order')
    await page.getByRole('button', { name: 'احفظ' }).click()
    await expectNoOverflow(page, 'on the way')
    await visit(page, '/reports/expiry', 'expiry list')
    await visit(page, '/reports/shortages', 'shortages')
    await visit(page, '/reports/missing', 'missing pieces')
    await visit(page, '/reports/delivery', 'company deliveries')
    await visit(page, '/reports/reps', 'representatives')
    await visit(page, '/reports/stagnant', 'stagnant items')
    await visit(page, '/reports/prices', 'price changes')
    await expect(page.getByText(/اتغير|زاد/).first()).toBeVisible()
    await visit(page, `/items/${code(3)}`, 'price trail')
    await visit(page, `/reports/batch?no=${LONG_BATCH}`, 'batch trace')
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByText('الصرف مش بيسجّل التشغيلة')).toBeVisible()
    await expect(page.getByText('بالكتير لسه في المخزن').first()).toBeVisible()
    await page.emulateMedia({ media: null })
    await visit(page, '/reports/cards', 'item cards')
    await visit(page, '/reports/count-sheet', 'count sheet')
    await visit(page, `/reports/item/${code(2)}`, 'item statement')
    await visit(page, '/count', 'stock count')
    await page.getByRole('button', { name: /^عدّ النهارده/ }).click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectNoOverflow(page, 'a daily count')
    await visit(page, '/count/layout-check?scope=', 'counting')
    await visit(page, '/exports', 'exports')
    await visit(page, '/import', 'import')
    await visit(page, '/settings', 'settings')
    await visit(page, '/unsent', 'unsent')
    await visit(page, '/receive', 'new receipt')
    await visit(page, '/issue', 'new issue')
  })

  test('items with long names in the list', async ({ page }) => {
    await signInAsOwner(page, OWNER_UID)
    await page.getByRole('link', { name: 'الأصناف', exact: true }).click()
    const box = page.getByRole('search').getByRole('searchbox')
    await box.fill(LONG_TOKEN)
    await expect(page.getByRole('button', { name: new RegExp(code(2)) })).toBeVisible()
    await expectNoOverflow(page, 'items, searching a long name')
  })

  test('an issue batch with a short item and the substitute sheet', async ({ page }) => {
    test.setTimeout(120_000)
    await signInAsOwner(page, OWNER_UID)
    await page.getByRole('link', { name: 'صرف لمندوب' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('دفعة')
    await fillBatchHeader(page, `مندوب بإسم طويل جدا للاختبار ${RUN}`)
    await expectNoOverflow(page, 'issue, header filled')
    await addRequest(page, code(2), 6)
    const short = page.getByTestId('issue-item').filter({ hasText: NAME_SHORT.slice(0, 20) })
    await expect(short).toContainText('ناقص 2')
    await expectNoOverflow(page, 'issue, a short item')
    await short.getByRole('button', { name: 'هات بديل' }).click()
    await expect(page.getByRole('dialog', { name: /بديل لـ 2/ })).toBeVisible()
    await expectNoOverflow(page, 'substitute sheet')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('a receipt being counted, then reviewed', async ({ page }) => {
    test.setTimeout(120_000)
    await signInAsOwner(page, OWNER_UID)
    await page.getByRole('link', { name: 'استلام طلبية جديدة' }).click()
    await expect(currentStep(page)).toHaveText('البيانات')
    await expectNoOverflow(page, 'receive, the header step')
    await page.getByLabel('الشركة').fill(`شركة بإسم طويل جدا للاختبار ${LONG_TOKEN}`)
    await page.getByLabel('رقم الإذن').fill(`DN-${RUN}-AAAAAAAAAAAAAAAA`)
    await page.getByRole('button', { name: 'ابدأ العدّ' }).click()
    await expect(currentStep(page)).toHaveText('العدّ')
    await expectNoOverflow(page, 'receive, empty')

    await page.getByRole('button', { name: /^بيانات الإذن/ }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await expectNoOverflow(page, 'receive, header sheet')
    await sheet.getByRole('button', { name: 'حفظ', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    const search = page.getByRole('search').getByRole('combobox')
    await search.fill(String(PAGE_BASE + 1))
    await search.press('Enter')
    await expect(page.getByTestId('pending-line')).toContainText(NAME_RECEIVE)
    await expectNoOverflow(page, 'receive, a pending line')
    const card = page.getByTestId('pending-line')
    await field(card, 'رقم التشغيلة').fill(LONG_BATCH)
    await field(card, 'الصلاحية').fill('03/2031')
    await field(card, 'الكمية في الفاتورة').fill('3')
    await field(card, 'اللي اتعدّ').fill('2')
    // The ready line joins the receipt on review; going back shows it as a saved line.
    await toReview(page).click()
    await page.getByRole('button', { name: 'ارجع للعدّ' }).click()
    await expect(page.getByTestId('saved-line')).toHaveCount(1)
    await expectNoOverflow(page, 'receive, a saved line')
    await toReview(page).click()
    await expect(page.getByRole('table')).toBeVisible()
    await expectNoOverflow(page, 'receipt review, a count difference')

    // Posted, it is one piece short on the company's statement.
    await page.getByRole('button', { name: 'اكتب سبب الفرق' }).click()
    await page.getByRole('dialog').getByRole('textbox').fill(`ناقص ${UNBREAKABLE}`)
    await page.getByRole('dialog').getByRole('button', { name: 'حفظ السبب' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const accept = page.getByRole('checkbox')
    if (await accept.isVisible()) await accept.check()
    await approveReceipt(page)
    await visit(page, '/reports/companies', 'companies')
    const companies = page.getByRole('list', { name: 'الشركات' })
    await companies.getByRole('link', { name: LONG_TOKEN }).click()
    await expect(page.getByRole('list', { name: 'أصناف فيها فرق' })).toContainText('ناقص 1')
    await expectNoOverflow(page, 'one company')
    await visit(page, '/reports/day', 'end of day, with a receipt')
    await expect(page.getByRole('list', { name: 'اللي دخل' })).toContainText(NAME_RECEIVE)
    await visit(page, '/reports/missing', 'missing pieces, with one')
    await page.getByRole('button', { name: 'اقفل الناقص ده' }).first().click()
    await expectNoOverflow(page, 'closing a missing piece')
    await visit(page, '/', 'home, with a missing piece')
    await page.locator('summary', { hasText: 'ناقص من الشركات' }).click()
    await expect(page.getByRole('list', { name: 'ناقص من الشركات' })).toContainText(NAME_RECEIVE)
    await expectNoOverflow(page, 'home, what is waiting')

    // One piece goes back to the company, on a permit that its statement lists.
    await visit(page, '/company-return', 'returns to a company')
    await visit(page, '/company-return/new', 'a new return')
    await page.getByLabel('الشركة').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'ضيف صنف' }).click()
    await page
      .getByRole('dialog')
      .getByRole('searchbox')
      .fill(String(PAGE_BASE + 1))
    await page.getByRole('dialog').getByRole('button').filter({ hasText: NAME_RECEIVE }).click()
    await page.getByLabel(/^كمية /).fill('1')
    await page.getByRole('button', { name: 'تالف', exact: true }).click()
    await expectNoOverflow(page, 'a new return, filled')
    await page.getByRole('button', { name: 'سجّل المرتجع' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('إذن مرتجع رقم')
    await expectNoOverflow(page, 'a return permit')
    await visit(page, '/company-return', 'returns, with one')
    await visit(page, '/reports/companies', 'companies, with a return')
    await page.getByRole('list', { name: 'الشركات' }).getByRole('link').first().click()
    await expect(page.getByRole('list', { name: 'مرتجع للشركة' })).toBeVisible()
    await expectNoOverflow(page, 'a company with a return')

    // One piece is lent to a hospital, comes back, and the permit is listed as done.
    await visit(page, '/loans', 'loans')
    await visit(page, '/loans/new?side=lent', 'a new loan')
    await page.getByLabel('المستشفى').fill('مستشفى باسم طويل جدا للتأكد من عرض الشاشة')
    await page.getByRole('button', { name: 'ضيف صنف' }).click()
    await page
      .getByRole('dialog')
      .getByRole('searchbox')
      .fill(String(PAGE_BASE + 1))
    await page.getByRole('dialog').getByRole('button').filter({ hasText: NAME_RECEIVE }).click()
    await page.getByLabel(/^كمية /).fill('1')
    await expectNoOverflow(page, 'a new loan, filled')
    await page.getByRole('button', { name: 'سجّل السلفة' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('إذن سلفة رقم')
    await expectNoOverflow(page, 'a loan, open')
    await page.getByRole('button', { name: 'كله رجع' }).click()
    await page.getByRole('button', { name: 'سجّل الرجوع' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'خلص' })).toBeVisible()
    await expectNoOverflow(page, 'a loan paid back')
  })

  test('the sealed receipt page with long item names; the bottom bar still takes clicks', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await signInAsOwner(page, OWNER_UID)
    await receiveOneLine(page, {
      deliveryNo: `DN-${RUN}`,
      pageNo: PAGE_BASE + 1,
      itemName: NAME_RECEIVE,
      qty: 3,
    })
    await expectNoOverflow(page, 'sealed receipt')

    // A receipt is a task: the flow has the whole screen.
    const nav = page.getByRole('navigation', { name: 'التنقل الرئيسي' })
    await expect(nav).toHaveCount(0)
    await page.goto('/')
    await nav.getByRole('link', { name: 'الأصناف', exact: true }).click()
    await expect(page).toHaveURL(/\/items$/)
  })

  test('the + opens a sheet with receive and issue', async ({ page }) => {
    await signInAsOwner(page, OWNER_UID)
    // Home has the two jobs as buttons already.
    const plus = page.getByRole('button', { name: 'عملية جديدة: استلام أو صرف' })
    await expect(plus).toBeHidden()
    await page.getByRole('link', { name: 'المستندات', exact: true }).click()
    await plus.click()
    const sheet = page.getByRole('dialog', { name: 'عملية جديدة' })
    await expect(sheet.getByRole('link', { name: 'استلام' })).toBeVisible()
    await expectNoOverflow(page, 'the + sheet')
    await sheet.getByRole('link', { name: 'صرف' }).click()
    await expect(page).toHaveURL(/\/issue$/)
    await expect(page.getByRole('navigation', { name: 'التنقل الرئيسي' })).toHaveCount(0)
  })
})

test.describe('a wide screen', () => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  test.use({ viewport: { width: 1280, height: 800 } })

  test('shows the side rail with the two jobs, and does not scroll sideways', async ({ page }) => {
    await ensureOwnerAccount(page.request, OWNER_UID)
    await signInAsOwner(page, OWNER_UID)
    const nav = page.getByRole('navigation', { name: 'التنقل الرئيسي' })
    await expect(nav.getByRole('link', { name: 'استلام' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'عملية جديدة: استلام أو صرف' })).toBeHidden()
    // RTL: the rail sits at the right edge.
    const box = await nav.boundingBox()
    expect(box?.x ?? 0).toBeGreaterThan(1000)
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBeLessThanOrEqual(widths.client)

    // The items are a table there, and a heading sorts it.
    await nav.getByRole('link', { name: 'الأصناف', exact: true }).click()
    const table = page.getByRole('table', { name: 'الأصناف' })
    await table.getByRole('button', { name: 'الرصيد' }).click()
    await expect(page).toHaveURL(/sort=balance/)
    await expect(table.getByRole('columnheader', { name: 'الرصيد' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
  })

  test('issues from the keyboard into a table, with the summary beside it', async ({ page }) => {
    await ensureOwnerAccount(page.request, OWNER_UID)
    await seedItems(page.request, ITEMS)
    await signInAsOwner(page, OWNER_UID)
    const nav = page.getByRole('navigation', { name: 'التنقل الرئيسي' })
    await nav.getByRole('link', { name: 'صرف' }).click()
    // The rail stays beside the task, without the two jobs.
    await expect(nav.getByRole('link', { name: 'الأصناف', exact: true })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'صرف' })).toHaveCount(0)
    await fillBatchHeader(page, `مندوب ${RUN}`)

    const search = page.getByRole('search').getByRole('combobox')
    await expect(search).toBeFocused()
    for (const n of [2, 3]) {
      await page.keyboard.type(String(PAGE_BASE + n))
      await expect(page.getByRole('option').filter({ hasText: code(n) })).toBeVisible()
      await page.keyboard.press('Enter')
      const row = page.getByTestId('issue-item').filter({ hasText: code(n) })
      await expect(row.getByLabel(/الكمية المطلوبة/)).toBeFocused()
      await page.keyboard.type('3')
      await page.keyboard.press('Enter')
      await expect(row.getByLabel(/الكمية المطلوبة/)).toHaveValue('3')
      await expect(search).toBeFocused()
    }
    const summary = page.getByRole('region', { name: 'ملخص الدفعة' })
    await expect(summary).toContainText('أصناف مطلوبة2')

    for (const width of [1200, 1366]) {
      await page.setViewportSize({ width, height: 768 })
      const m = await measure(page)
      expect(m.offenders, `at ${width}`).toEqual([])
      // Beside the table (to its left, in Arabic), not under it.
      const [panel, row] = await Promise.all([
        summary.boundingBox(),
        page.getByTestId('issue-item').first().boundingBox(),
      ])
      expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBeLessThanOrEqual(row?.x ?? 0)
    }
  })

  test('counts a receipt from the keyboard', async ({ page }) => {
    await ensureOwnerAccount(page.request, OWNER_UID)
    await seedItems(page.request, ITEMS)
    await signInAsOwner(page, OWNER_UID)
    await page
      .getByRole('navigation', { name: 'التنقل الرئيسي' })
      .getByRole('link', { name: 'استلام' })
      .click()
    await page.getByLabel('رقم الإذن').fill(`DK-${RUN}`)
    await page.getByRole('button', { name: 'ابدأ العدّ' }).click()
    const search = page.getByRole('search').getByRole('combobox')
    await expect(search).toBeFocused()
    await page.keyboard.type(String(PAGE_BASE + 1))
    await expect(page.getByRole('option').filter({ hasText: code(1) })).toBeVisible()
    await page.keyboard.press('Enter')
    const card = page.getByTestId('pending-line')
    await expect(field(card, 'اللي اتعدّ')).toBeFocused()
    for (const text of ['5', '6', 'LOT-1', '03/2031']) {
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
    }
    await expect(search).toBeFocused()
    await expect(field(card, 'الكمية في الفاتورة')).toHaveValue('6')
    await expect(page.getByRole('region', { name: 'ملخص الاستلام' })).toContainText(
      'فيها فرق عن الفاتورة1',
    )
    // The next item sends the line to the table.
    await page.keyboard.type(String(PAGE_BASE + 2))
    await expect(page.getByRole('option').filter({ hasText: code(2) })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('saved-line')).toContainText('ناقص 1')
    expect((await measure(page)).offenders).toEqual([])
  })
})
