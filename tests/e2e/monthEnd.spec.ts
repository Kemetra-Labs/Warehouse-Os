import { expect, test, type APIRequestContext } from '@playwright/test'
import {
  clearStore,
  EMULATORS,
  ensureOwnerAccount,
  NEEDS_EMULATORS,
  seedEntry,
  seedItems,
  signInAsOwner,
} from './emulatorApi'

/**
 * The month-end file prints as one: a first page that lists it, then every paper from the top of a
 * page of its own.
 *
 * Needs the Firebase emulators: `npm run test:e2e:full`.
 */
const OWNER_UID = 'test-owner'
const MONTH = '2026-10'
const code = (n: number): string => `MND-${String(n).padStart(3, '0')}`
const nameOf = (n: number): string => `مسمار قشري ذاتي القلاووظ ${n}`

interface Move {
  readonly id: string
  readonly itemCode: string
  readonly qty: number
  readonly type: string
  readonly source: { readonly kind: string; readonly id: string | null }
  readonly supplier?: string
  readonly docNumber?: string
  readonly reason?: string
  readonly substituteFor?: { readonly itemCode: string; readonly qty: number }
}
const move = (day: string, over: Move) => ({
  businessDate: day,
  priceMinor: 12_550,
  batchNo: null,
  expiry: null,
  docNumber: null,
  reference: null,
  note: null,
  supplier: null,
  substituteFor: null,
  reverses: null,
  reason: null,
  deviceId: 'e2e-seed',
  createdBy: OWNER_UID,
  ...over,
})

/** `items` items received short, issued with a substitute, counted and lent in the month. */
async function seedMonth(request: APIRequestContext, items: number): Promise<void> {
  const numbers = Array.from({ length: items }, (_, i) => i + 1)
  await seedItems(
    request,
    numbers.map((n) => ({
      code: code(n),
      page: n,
      nameAr: nameOf(n),
      size: '3.5 × 40',
      priceMinor: 12_550,
    })),
  )
  const received = `${MONTH}-05`
  await seedEntry(request, 'mnd-r', {
    kind: 'receipt',
    businessDate: received,
    movements: numbers.map((n) =>
      move(received, {
        id: `mnd-r-L${n}`,
        type: 'إضافة',
        itemCode: code(n),
        qty: 9,
        supplier: 'شركة الأمل',
        source: { kind: 'receipt', id: 'mnd-r' },
      }),
    ),
    receipt: {
      supplier: 'شركة الأمل',
      deliveryNo: '771',
      invoiceNo: 'INV-9',
      invoiceDate: null,
      supplyRequestNo: null,
      supplyOrderNo: null,
      businessDate: received,
      lines: numbers.map((n) => ({
        n,
        itemCode: code(n),
        scannedGtin: null,
        authorityCode: null,
        batchNo: null,
        mfgDate: null,
        expiry: null,
        invoicedQty: 10,
        countedQty: 9,
        priceMinor: 12_550,
        prevPriceMinor: 12_550,
        diffReason: 'ناقص من المورد',
        expiredReason: null,
      })),
    },
  })
  const issued = `${MONTH}-12`
  await seedEntry(request, 'mnd-i', {
    kind: 'issue',
    businessDate: issued,
    movements: [
      move(issued, {
        id: 'mnd-i-L1',
        type: 'صرف',
        itemCode: code(1),
        qty: 2,
        source: { kind: 'issue', id: 'mnd-i' },
        substituteFor: { itemCode: code(2), qty: 2 },
      }),
    ],
    issue: {
      number: 1,
      rep: 'إيجي فيكس',
      businessDate: issued,
      permits: ['1001'],
      requested: [{ itemCode: code(2), qty: 2, priceMinor: 12_550 }],
      requestedValueMinor: 25_100,
      issuedValueMinor: 25_100,
      issued: [
        {
          n: 1,
          itemCode: code(1),
          qty: 2,
          batchNo: null,
          expiry: null,
          forItemCode: code(2),
          negativeReason: null,
        },
      ],
    },
  })
  const lent = `${MONTH}-15`
  await seedEntry(request, 'ln-mnd-L1', {
    kind: 'manual',
    businessDate: lent,
    reason: 'سلفة',
    movements: [
      move(lent, {
        id: 'ln-mnd-L1',
        type: 'تسوية',
        itemCode: code(1),
        qty: -3,
        docNumber: '4',
        supplier: 'مستشفى بنها التعليمي',
        reason: 'سلفة',
        source: { kind: 'manual', id: 'ln-mnd' },
      }),
    ],
  })
  const counted = `${MONTH}-28`
  const countOf = (scope: string, of: readonly number[]) => ({
    kind: 'count',
    businessDate: counted,
    count: {
      businessDate: counted,
      scope,
      lines: of.map((n) => ({
        itemCode: code(n),
        countedQty: 8,
        bookQty: 9,
        bookMoves: 1,
        bookSum: 1,
        priceMinor: 12_550,
        countedAtMs: Date.parse(`${counted}T09:00:00Z`),
        reason: 'فرق جرد',
      })),
    },
  })
  await seedEntry(request, 'mnd-c', countOf('', numbers))
  await seedEntry(
    request,
    'mnd-d',
    countOf(`daily:${JSON.stringify([code(1), code(2)])}`, [1, 2].slice(0, items)),
  )
}

test('the month-end file prints whole, each paper from the top of a page', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedMonth(request, 3)
  await signInAsOwner(page, OWNER_UID)
  await page.goto(`/reports/month-end?month=${MONTH}`)
  const list = page.getByRole('list', { name: 'ورق الملف' })
  await expect(list.getByRole('listitem')).toHaveCount(6)
  await expect(list).not.toContainText('مفيش في الشهر ده')

  const papers = page.getByTestId('report-paper')
  await expect(papers).toHaveCount(6)
  await expect(papers.first()).toBeHidden()
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  // The list, and six short papers: one page each.
  expect(pdf.match(/\/Type\s*\/Page\b/g)?.length).toBe(7)
})

test('the custody handover prints whole, signed for on its first page', async ({
  page,
  request,
}) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  await clearStore(request)
  await ensureOwnerAccount(request, OWNER_UID)
  await seedMonth(request, 3)
  await signInAsOwner(page, OWNER_UID)
  await page.goto(`/reports/handover?day=${MONTH}-31&reason=committee`)
  await expect(page.getByRole('list', { name: 'ملخص العهدة' }).getByRole('listitem')).toHaveCount(6)
  await page.getByLabel('اسم أمين المخزن').fill('أحمد علي')
  await expect(page.getByTestId('report-paper')).toHaveCount(4)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByText('راجعت اللجنة برئاسة')).toBeVisible()
  await expect(page.getByText('الاسم: أحمد علي').first()).toBeVisible()
  await page.emulateMedia({ media: null })
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  // The first page, the balances, the differences, the loan and the missing pieces.
  expect(pdf.match(/\/Type\s*\/Page\b/g)?.length).toBe(5)
})
