/**
 * The made-up store that training starts from: a few items, companies and people that do not
 * exist, and three weeks of documents. The codes start with TRN, which no real item has.
 * Documents are built by the same rules that build a real one.
 */
import { issueEntry, receiptEntry } from '../domain/entry'
import { cairoToday } from '../domain/dates'
import { toPostBatch as toIssueBatch } from '../domain/issue'
import { newDraft, newLine, toPostBatch as toReceiptBatch } from '../domain/receipt'

export const TRAINING_USER = {
  uid: 'training',
  email: null,
  displayName: 'تدريب',
} as const

const CTX = { uid: TRAINING_USER.uid, deviceId: 'training' }
const FIRST_COMPANY = 'شركة التدريب الأولى'
const SECOND_COMPANY = 'شركة التدريب التانية'
const DAY_MS = 24 * 60 * 60 * 1000

/** Code, category, name, size, price in piastres, company, barcode, shelf. */
type Row = readonly [string, string, string, string, number, string, string | null, string]

const ITEMS: readonly Row[] = [
  ['TRN-01', 'شرائح', 'شريحة مستقيمة 6 ثقوب', '4.5', 45000, FIRST_COMPANY, '2000000000015', 'رف 1'],
  ['TRN-02', 'شرائح', 'شريحة مستقيمة 8 ثقوب', '4.5', 52000, FIRST_COMPANY, '2000000000022', 'رف 1'],
  ['TRN-03', 'شرائح', 'شريحة مستقيمة 10 ثقوب', '4.5', 60000, FIRST_COMPANY, null, 'رف 1'],
  ['TRN-04', 'مسامير', 'مسمار قشري', '4.5x30', 3500, FIRST_COMPANY, '2000000000046', 'رف 2'],
  ['TRN-05', 'مسامير', 'مسمار قشري', '4.5x40', 3800, FIRST_COMPANY, '2000000000053', 'رف 2'],
  ['TRN-06', 'مسامير', 'مسمار إسفنجي', '6.5x60', 6500, FIRST_COMPANY, null, 'رف 2'],
  [
    'TRN-07',
    'مسامير نخاعية',
    'مسمار نخاعي فخذ',
    '10x380',
    210000,
    SECOND_COMPANY,
    '2000000000077',
    'دولاب 1',
  ],
  ['TRN-08', 'مسامير نخاعية', 'مسمار نخاعي قصبة', '9x320', 195000, SECOND_COMPANY, null, 'دولاب 1'],
  ['TRN-09', 'أسلاك', 'سلك كيرشنر', '2.0', 2500, SECOND_COMPANY, '2000000000091', 'رف 3'],
  ['TRN-10', 'أسلاك', 'سلك كيرشنر', '1.5', 2300, SECOND_COMPANY, null, 'رف 3'],
]

const PRICES = ITEMS.map(([code, , , , priceMinor]) => ({ code, priceMinor, gtins: [] }))
const priceOf = (code: string): number => PRICES.find((p) => p.code === code)?.priceMinor ?? 0

interface Came {
  readonly code: string
  readonly qty: number
  /** On the invoice, when it is not what was counted. */
  readonly invoiced?: number
  readonly batchNo: string
  /** Days from today. */
  readonly expiresIn: number
}

type Docs = readonly (readonly [path: string, data: Readonly<Record<string, unknown>>])[]

/** Every document of the store on its first day, by path. */
export function seedDocs(now: Date): Docs {
  const at = (daysAgo: number): Date => new Date(now.getTime() - daysAgo * DAY_MS)
  const day = (daysAgo: number): string => cairoToday(at(daysAgo))

  const receipt = (
    id: string,
    daysAgo: number,
    supplier: string,
    deliveryNo: string,
    lines: readonly Came[],
  ): Docs[number] => {
    const draft = {
      ...newDraft(day(daysAgo)),
      supplier,
      deliveryNo,
      invoiceNo: `F-${deliveryNo}`,
      lines: lines.map((l, i) => ({
        ...newLine(i + 1),
        itemCode: l.code,
        batchNo: l.batchNo,
        expiry: day(-l.expiresIn),
        invoicedQty: l.invoiced ?? l.qty,
        countedQty: l.qty,
        priceMinor: priceOf(l.code),
        prevPriceMinor: priceOf(l.code),
        diffReason: l.invoiced === undefined ? null : 'ناقص من الكرتونة',
      })),
    }
    const batch = toReceiptBatch(draft, { id, items: PRICES, ...CTX })
    return [`entries/${id}`, { ...receiptEntry(draft, batch, CTX), postedAt: at(daysAgo) }]
  }

  const issue = (
    id: string,
    daysAgo: number,
    number: number,
    rep: string,
    lines: readonly (readonly [code: string, qty: number])[],
  ): Docs[number] => {
    const draft = {
      number,
      rep,
      permits: [`${9000 + number}`],
      businessDate: day(daysAgo),
      requested: lines.map(([itemCode, qty]) => ({
        itemCode,
        qty,
        priceMinor: priceOf(itemCode),
      })),
      issued: lines.map(([itemCode, qty], i) => ({
        n: i + 1,
        itemCode,
        qty,
        batchNo: null,
        expiry: null,
        forItemCode: null,
        negativeReason: null,
      })),
    }
    const batch = toIssueBatch(draft, { id, items: PRICES, ...CTX })
    return [`entries/${id}`, { ...issueEntry(draft, batch, CTX), postedAt: at(daysAgo) }]
  }

  return [
    ...ITEMS.map(
      ([code, category, nameAr, size, priceMinor, supplier, gtin, location], i): Docs[number] => [
        `items/${code}`,
        {
          code,
          page: i + 1,
          category,
          nameAr,
          nameEn: '',
          material: '',
          size,
          unit: 'قطعة',
          supplier,
          gtins: gtin === null ? [] : [gtin],
          authorityCode: null,
          priceMinor,
          reorderManual: null,
          location,
          active: true,
          updatedAt: at(21),
        },
      ],
    ),
    // The reminders of the real store have nothing to say here.
    ['settings/app', { lastBackupAt: now }],
    receipt('training-r1', 20, FIRST_COMPANY, '7001', [
      { code: 'TRN-01', qty: 12, batchNo: 'A100', expiresIn: 900 },
      { code: 'TRN-02', qty: 6, batchNo: 'A101', expiresIn: 900 },
      { code: 'TRN-04', qty: 60, batchNo: 'A102', expiresIn: 60 },
      { code: 'TRN-05', qty: 40, batchNo: 'A103', expiresIn: 700 },
      { code: 'TRN-06', qty: 20, batchNo: 'A104', expiresIn: 700 },
    ]),
    receipt('training-r2', 12, SECOND_COMPANY, '8001', [
      { code: 'TRN-07', qty: 4, invoiced: 5, batchNo: 'B200', expiresIn: 1100 },
      { code: 'TRN-08', qty: 3, batchNo: 'B201', expiresIn: 1100 },
      { code: 'TRN-09', qty: 30, batchNo: 'B202', expiresIn: 500 },
    ]),
    issue('training-i1', 9, 1, 'مندوب تدريب 1', [
      ['TRN-01', 2],
      ['TRN-04', 12],
    ]),
    issue('training-i2', 4, 2, 'مندوب تدريب 2', [
      ['TRN-02', 5],
      ['TRN-05', 10],
      ['TRN-07', 1],
    ]),
    issue('training-i3', 1, 3, 'مندوب تدريب 1', [
      ['TRN-08', 3],
      ['TRN-09', 6],
    ]),
  ]
}
