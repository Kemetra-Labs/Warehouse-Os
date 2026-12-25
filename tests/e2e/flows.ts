import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Screen-level steps shared by the emulator-gated E2E specs (receive, issue, offline sync).
 * They only click and type; they never touch Firestore.
 */

type ScanWindow = Window & { __scanQueue: { rawValue: string; format: string }[] }

/** Replaces `BarcodeDetector` with one that reads from `window.__scanQueue` . */
export async function installFakeDetector(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as ScanWindow
    w.__scanQueue = []
    class FakeBarcodeDetector {
      static getSupportedFormats(): Promise<string[]> {
        return Promise.resolve(['ean_13', 'ean_8', 'upc_a', 'code_128', 'data_matrix', 'qr_code'])
      }
      detect(): Promise<{ rawValue: string; format: string }[]> {
        const next = w.__scanQueue.shift()
        return Promise.resolve(next ? [next] : [])
      }
    }
    Object.defineProperty(window, 'BarcodeDetector', { value: FakeBarcodeDetector })
  })
}

/** A labelled input inside a line card. */
export const field = (card: Locator, label: string): Locator =>
  card.locator('label', { hasText: label }).locator('input').first()

/** Shows a barcode to the fake camera once. */
export const scan = (page: Page, rawValue: string, format = 'ean_13'): Promise<number> =>
  page.evaluate(
    ([value, fmt]) =>
      (window as unknown as ScanWindow).__scanQueue.push({ rawValue: value!, format: fmt! }),
    [rawValue, format],
  )

/** The step a task is on, as its bar marks it. */
export const currentStep = (page: Page): Locator => page.locator('[aria-current="step"]')

/** The button that goes from counting to the review; it says what is missing until it can. */
export const toReview = (page: Page): Locator => page.getByTestId('to-review')

/** From home: a new receipt, its header, and on to counting. */
export async function startReceipt(page: Page, deliveryNo: string): Promise<void> {
  await page.getByRole('link', { name: 'استلام طلبية جديدة' }).click()
  await expect(currentStep(page)).toHaveText('البيانات')
  await page.getByLabel('الشركة').fill('شركة اختبار')
  await page.getByLabel('رقم الإذن').fill(deliveryNo)
  await page.getByLabel('رقم الفاتورة').fill('INV-7')
  await page.getByRole('button', { name: 'ابدأ العدّ' }).click()
  await expect(currentStep(page)).toHaveText('العدّ')
}

export interface LineValues {
  readonly batchNo: string
  readonly expiry: string
  readonly invoiced: number
  readonly counted: number
}

/** Fills the open line's card. */
export async function fillLine(card: Locator, line: LineValues): Promise<void> {
  await field(card, 'رقم التشغيلة').fill(line.batchNo)
  await field(card, 'الصلاحية').fill(line.expiry)
  await field(card, 'الكمية في الفاتورة').fill(String(line.invoiced))
  await field(card, 'اللي اتعدّ').fill(String(line.counted))
}

/** Types a page number in the search box: the item opens as the pending line. */
export async function openLineByPage(page: Page, pageNo: number, name: string): Promise<Locator> {
  const box = page.getByRole('search').getByRole('combobox')
  await box.fill(String(pageNo))
  // Listed means the items have loaded; Enter before that finds nothing.
  await expect(page.getByRole('option').filter({ hasText: name })).toBeVisible()
  await box.press('Enter')
  const card = page.getByTestId('pending-line')
  await expect(card).toContainText(name)
  return card
}

export const postedSeal = (page: Page): Locator => page.locator('svg[aria-label*="معتمد"]')

/** On the review: اعتماد, then the sheet's own button, which is the one that posts. */
export async function approveReceipt(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'اعتماد', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'أيوه، اعتمد الإذن' }).click()
  await expect(postedSeal(page)).toBeVisible()
}

export interface ReceiptStep {
  readonly deliveryNo: string
  /** The item's page number: typing it finds the item without a camera. */
  readonly pageNo: number
  readonly itemName: string
  readonly qty: number
}

/** Opens a new receipt from home, receives one line (counted = invoiced) and posts it. */
export async function receiveOneLine(page: Page, step: ReceiptStep): Promise<void> {
  await startReceipt(page, step.deliveryNo)
  const card = await openLineByPage(page, step.pageNo, step.itemName)
  await fillLine(card, {
    batchNo: 'SYNC-1',
    expiry: '03/2031',
    invoiced: step.qty,
    counted: step.qty,
  })
  // No add step: the ready line joins the receipt when review opens.
  await toReview(page).click()
  await approveReceipt(page)
}

/** Step 1 of issuing: the representative and two permits, then the step folds to its summary. */
export async function fillBatchHeader(page: Page, rep: string): Promise<void> {
  const details = page.getByTestId('batch-details')
  const edit = details.getByRole('button', { name: /^تعديل/ })
  if ((await edit.count()) > 0) await edit.click()
  await details.getByLabel('اسم المندوب').fill(rep)
  const permit = details.getByLabel(/رقم إذن المريض/)
  await permit.fill('10x1')
  await expect(details.getByRole('alert')).toContainText('أرقام بس')
  await expect(details.getByRole('button', { name: 'إضافة إذن' })).toBeDisabled()
  for (const number of ['1001', '1002']) {
    await permit.fill(number)
    await details.getByRole('button', { name: 'إضافة إذن' }).click()
  }
  await expect(
    details.getByRole('list', { name: 'أرقام الأذون' }).getByRole('listitem'),
  ).toHaveCount(2)
  await details.getByRole('button', { name: /^تمام/ }).click()
  await expect(details.getByLabel(/رقم إذن المريض/)).toHaveCount(0)
}

/** Searches by item code: the item goes on the batch with one piece, then its stepper is set. */
export async function addRequest(page: Page, itemCode: string, qty: number): Promise<void> {
  const box = page.getByRole('search').getByRole('combobox')
  await box.fill(itemCode)
  await expect(page.getByRole('option').filter({ hasText: itemCode })).toBeVisible()
  await box.press('Enter')
  const card = page.getByTestId('issue-item').filter({ hasText: itemCode })
  await card.getByLabel(/الكمية المطلوبة/).fill(String(qty))
}

/** Opens a new issue batch from home, fills it for `rep`, and adds one requested item. */
export async function startIssue(
  page: Page,
  rep: string,
  itemCode: string,
  qty: number,
): Promise<void> {
  await page.getByRole('link', { name: 'صرف لمندوب' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('دفعة')
  await fillBatchHeader(page, rep)
  await addRequest(page, itemCode, qty)
}

/**
 * Posts the batch: راجع only opens the review; اعتماد there asks to confirm, and the confirm posts.
 * The seal appears at once, even offline.
 */
export async function approveIssue(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^راجع/ }).click()
  await page.getByRole('button', { name: 'اعتماد', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'أيوه، اعتمد الدفعة' }).click()
  await expect(postedSeal(page)).toBeVisible()
}

/** The home button under a document that was just posted. */
export async function backHome(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'الرئيسية', exact: true }).click()
  await expect(page.getByRole('link', { name: 'استلام طلبية جديدة' })).toBeVisible()
}

/**
 * The sync pill, by its state: `synced`, `pending`, `failed` or `offline`. A phone shows it in the
 * station bar, or in the bar of the task it is on.
 */
export const pill = (page: Page, kind: 'synced' | 'pending' | 'failed' | 'offline'): Locator =>
  page.locator(`button[data-kind="${kind}"]`).filter({ visible: true })

/** Visits each lazy screen once while online, so its chunk is cached before going offline. */
export async function warmLazyScreens(page: Page): Promise<void> {
  for (const link of ['استلام طلبية جديدة', 'صرف لمندوب']) {
    await page.getByRole('link', { name: link }).click()
    // Both are full-screen tasks with their own ✕ out.
    await page.getByRole('button', { name: /^خروج/ }).click()
    await expect(page.getByRole('link', { name: 'استلام طلبية جديدة' })).toBeVisible()
  }
}

/** Opens the made-up store of training mode. It needs no Firebase. */
export async function openTraining(page: Page): Promise<void> {
  // A picture of the app's own, not the app: the real store is never opened here.
  await page.goto('/icons/icon-192.png')
  await page.evaluate(() => {
    sessionStorage.setItem('warehouse.training.on', 'e2e')
    localStorage.setItem('warehouse.training.leftOpen', '1')
  })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'استلام طلبية جديدة' })).toBeVisible()
}
