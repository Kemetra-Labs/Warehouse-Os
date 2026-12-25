import { describe, expect, it } from 'vitest'
import {
  allDocuments,
  filterDocuments,
  filterRecords,
  foundNotes,
} from '../../../src/domain/documents'
import type { MovementRow } from '../../../src/domain/entry'
import { ledgerRecords } from '../../../src/domain/ledgerRecords'
import { loans, planLoan, planLoanCancel, planPayback } from '../../../src/domain/loan'
import type { Settlement } from '../../../src/domain/missing'
import { mov } from '../../helpers/exportFixtures'

const at = (ms: number) => ({ toMillis: () => ms })
const receipt = {
  id: 'r1',
  status: 'posted' as const,
  businessDate: '2026-12-01',
  postedAt: at(1_000),
  deliveryNo: '19808953',
  invoiceNo: 'INV-77',
  supplyOrderNo: '5150',
  supplier: 'المركز الدولي للمسامير',
  lines: [
    { diffReason: 'كرتونة مفتوحة', expiredReason: null },
    { diffReason: 'كرتونة مفتوحة', expiredReason: 'وافق عليها المدير' },
  ],
}
const batch = {
  id: 'b1',
  status: 'cancelled' as const,
  businessDate: '2026-12-02',
  postedAt: at(2_000),
  number: 11,
  rep: 'محمود السيد',
  permits: ['6001', '6002'],
  requested: [1],
}
const draft = { ...batch, id: 'b2', status: 'draft' as const, number: 12, postedAt: null }
const docs = allDocuments([receipt], [batch, draft])

describe('the documents of the store', () => {
  it('lists drafts first, then the last posted', () => {
    expect(docs.map((d) => d.key)).toEqual(['b-b2', 'b-b1', 'r-r1'])
  })

  it.each([
    ['a patient permit', '6002', ['b-b2', 'b-b1']],
    ['the representative', 'محمود', ['b-b2', 'b-b1']],
    ['the batch number', '11', ['b-b1']],
    ['the company', 'الدولى', ['r-r1']],
    ['a plural in its name', 'المسامير', ['r-r1']],
    ['the delivery number, in Arabic digits', '١٩٨٠٨٩٥٣', ['r-r1']],
    ['the invoice', 'inv-77', ['r-r1']],
    ['the supply order', '5150', ['r-r1']],
    ['nothing written on any', '9999', []],
    ['its day', '01/12', ['r-r1']],
    ['its whole date', '1/12/2026', ['r-r1']],
    ['its date with a short year', '01-12-26', ['r-r1']],
    ['its month', '12/2026', ['b-b2', 'b-b1', 'r-r1']],
    ['its month written year first', '2026/12', []],
    ['its month by name, in Arabic digits', 'ديسمبر ٢/١٢', ['b-b2', 'b-b1']],
    ['another month', '11/2026', []],
    ['another year', '01/12/2025', []],
    ['a sign that is no word', 'x', []],
  ])('finds a document by %s', (_what, text, keys) => {
    expect(filterDocuments(docs, null, text).map((d) => d.key)).toEqual(keys)
  })

  it('narrows to one kind', () => {
    expect(filterDocuments(docs, 'receipt', '').map((d) => d.key)).toEqual(['r-r1'])
  })
})

it('keeps a number written with a dash in its order, and finds it as it is typed', () => {
  const dashed = allDocuments([{ ...receipt, deliveryNo: '2026-118' }], [])
  expect(dashed[0]?.title).toBe('استلام · إذن \u200F\u200E2026-118\u200E\u200F')
  expect(filterDocuments(dashed, null, '2026-118')).toHaveLength(1)
  expect(filterDocuments(dashed, null, 'إذن 118')).toHaveLength(1)
})

describe('a return to a company among the documents', () => {
  const permit = {
    id: 'sr-1',
    number: 3,
    day: '2026-11-30',
    postedAt: at(3_000),
    supplier: 'شركة الأمل',
    reason: 'مكسور',
    lines: [],
    cancelled: false,
    cancelReason: null,
    pieces: 0,
    valueMinor: 0,
  }
  const all = allDocuments([receipt], [], [], [permit])

  it('is listed by the time it was posted, and opens its own screen', () => {
    expect(all.map((d) => d.key)).toEqual(['s-sr-1', 'r-r1'])
    expect(all[0]).toMatchObject({
      kind: 'return',
      title: 'مرتجع للشركة · إذن 3',
      party: 'شركة الأمل',
      status: 'posted',
      link: '/company-return/sr-1',
    })
    expect(filterDocuments(all, 'return', 'نوفمبر').map((d) => d.key)).toEqual(['s-sr-1'])
  })
})

const keysOf = (found: readonly { readonly key: string }[]): string[] => found.map((d) => d.key)

describe('the notes written on a document', () => {
  const cancelled = {
    ...batch,
    cancelReason: 'المريض أجّل العملية',
    issued: [{ negativeReason: 'لسه ما اتسجلش استلامه' }],
  }
  const count = {
    id: 'c1',
    status: 'posted' as const,
    businessDate: '2026-12-03',
    postedAt: at(500),
    scope: '',
    lines: [{ reason: 'علبة وقعت' }, { reason: null }],
  }
  const settlement = (over: Partial<Settlement>): Settlement => ({
    id: 's',
    receiptId: 'r1',
    itemCode: 'SCR-01',
    supplier: '',
    deliveryNo: '',
    kind: 'credit',
    qty: 1,
    day: '2026-12-05',
    ref: 'CN-440',
    ...over,
  })
  const all = allDocuments(
    [receipt],
    [cancelled],
    [count],
    [],
    [],
    [
      settlement({}),
      settlement({ id: 's2', kind: 'dropped', ref: 'الشركة قفلت' }),
      settlement({ id: 's3', kind: 'came', ref: 'another-receipt' }),
    ],
  )

  it.each([
    ['why it was cancelled', 'العمليه', 'b-b1', 'سبب الإلغاء'],
    ['why a balance went below zero', 'استلامه', 'b-b1', 'سبب السالب'],
    ['why a delivery was short', 'مفتوحه', 'r-r1', 'سبب الفرق'],
    ['the note of an expired batch', 'المدير', 'r-r1', 'ملاحظة الصلاحية'],
    ['the supply order', '5150', 'r-r1', 'أمر التوريد'],
    ['the credit note', 'cn-440', 'r-r1', 'إشعار خصم'],
    ['why the missing was given up', 'قفلت', 'r-r1', 'سبب ترك الناقص'],
    ['why a count differed', 'علبة', 'c-c1', 'سبب الفرق'],
  ])('find it by %s, and say so', (_what, text, key, label) => {
    const found = filterDocuments(all, null, text)
    expect(keysOf(found)).toEqual([key])
    expect(foundNotes(found[0]!, text).map((n) => n.label)).toEqual([label])
  })

  it('mix with a name, and never show an id', () => {
    expect(keysOf(filterDocuments(all, null, 'محمود العملية'))).toEqual(['b-b1'])
    expect(filterDocuments(all, null, 'another-receipt')).toEqual([])
  })

  it('stay out of the way when the line already shows what was typed', () => {
    const [found] = filterDocuments(all, null, 'محمود')
    expect(foundNotes(found!, 'محمود')).toEqual([])
    expect(foundNotes(found!, '')).toEqual([])
    expect(foundNotes(found!, '02/12')).toEqual([])
  })
})

it('finds a name whatever its dots, letter forms and hidden marks', () => {
  const named = allDocuments([], [{ ...batch, rep: 'د.\u200Fفؤاد علی' }])
  for (const text of ['د.فؤاد', 'فواد', 'علي', 'د. فؤاد علي']) {
    expect(keysOf(filterDocuments(named, null, text))).toEqual(['b-b1'])
  }
  expect(filterDocuments(named, null, '.x.')).toEqual([])
  expect(filterDocuments(docs, null, '19.80')).toEqual([])
})

describe('a loan among the documents', () => {
  const who = { uid: 'u', deviceId: 'd' }
  const row = ({ id, movement }: { id: string; movement: object }): MovementRow =>
    mov({ ...movement, id, postedAt: at(4_000) })
  const given = planLoan(
    {
      id: 'ln-1',
      number: 7,
      hospital: 'مستشفى النور',
      note: 'طلب تليفون',
      businessDate: '2026-12-04',
      lines: [{ itemCode: 'SCR-01', qty: 4, batchNo: null, expiry: null, priceMinor: 10 }],
    },
    who,
  ).map(row)
  const back = planPayback(
    loans(given)[0]!,
    {
      id: 'p',
      number: 815,
      businessDate: '2026-12-06',
      lines: [{ itemCode: 'SCR-01', qty: 1 }],
    },
    who,
  ).map(row)
  const list = (movements: readonly MovementRow[]) => allDocuments([], [], [], [], loans(movements))

  it.each(['النور', '7', 'تليفون', '815', 'سلفة'])('is found by %s', (text) => {
    const found = filterDocuments(list([...given, ...back]), 'loan', text)
    expect(found).toMatchObject([{ title: 'سلفة · إذن 7', link: '/loans/ln-1', status: 'posted' }])
  })

  it('says when it was cancelled, and why', () => {
    const undo = planLoanCancel(loans(given)[0]!, {
      ...who,
      reason: 'اتكتب مرتين',
      today: '2026-12-05',
      movements: given,
    }).map(row)
    const found = filterDocuments(list([...given, ...undo]), null, 'مرتين')
    expect(found).toMatchObject([{ status: 'cancelled' }])
  })
})

describe('the ledger lines that have no document', () => {
  const manual = { kind: 'manual' as const, id: null }
  const imported = (row: number) => ({ kind: 'import' as const, id: null, row })
  const paper = { docNumber: '3344', supplier: 'شركة النيل', businessDate: '2026-03-02' }
  const records = ledgerRecords(
    [
      mov({
        id: 'a',
        type: 'تسوية',
        qty: -1,
        itemCode: 'SCR-01',
        source: manual,
        reason: 'مسمار مكسور',
        businessDate: '2026-12-10',
      }),
      mov({ id: 'rev-a', type: 'تسوية', source: manual, reverses: 'a', reason: 'لقيناه سليم' }),
      mov({ id: 'imp-r5', itemCode: 'SCR-01', source: imported(5), ...paper }),
      mov({ id: 'imp-r6', itemCode: 'SCR-02', source: imported(6), ...paper, note: 'ناقص علبة' }),
      mov({ id: 'imp-r7', itemCode: 'SCR-02', source: imported(7), businessDate: '2026-03-02' }),
      mov({ id: 'imp-r8', itemCode: 'SCR-02', source: imported(8), businessDate: '2026-03-02' }),
      mov({ id: 'x', source: { kind: 'receipt', id: 'r1' }, docNumber: '3344' }),
    ],
    [{ code: 'SCR-01', nameAr: 'مسمار كورتيكال', size: '' }],
  )
  const find = (text: string) => filterRecords(records, text)

  it('are found by the reason, and open that day of that item', () => {
    const [found] = find('مكسور')
    expect(found).toMatchObject({ title: 'تسوية', item: 'مسمار كورتيكال', status: 'cancelled' })
    const link = new URL(found!.link, 'http://x')
    expect(Object.fromEntries(link.searchParams)).toEqual({
      from: '2026-12-10',
      to: '2026-12-10',
      item: 'SCR-01',
      source: 'manual',
    })
    expect(keysOf(find('سليم'))).toEqual(['m-a'])
  })

  it('join the rows of one old paper, and only those', () => {
    expect(find('3344')).toMatchObject([{ key: 'm-imp-r5', items: 2, party: 'شركة النيل' }])
    expect(new URL(find('3344')[0]!.link, 'http://x').searchParams.has('item')).toBe(false)
    expect(keysOf(find('النيل علبة 3/2026'))).toEqual(['m-imp-r5'])
    expect(records.filter((r) => r.numbers.length === 0)).toHaveLength(3)
  })

  it('are narrowed by the kind of line, as documents are', () => {
    for (const text of ['إضافة 3344', 'إذن 3344', 'إضافة النيل']) {
      expect(keysOf(find(text))).toEqual(['m-imp-r5'])
    }
    expect(keysOf(find('تسوية مكسور'))).toEqual(['m-a'])
    expect(find('صرف 3344')).toEqual([])
  })

  it('do not come for nothing typed, a date alone, an item or a kind of movement', () => {
    for (const text of ['', ' ', 'مارس', '02/03/2026', 'كورتيكال', 'تسوية']) {
      expect(find(text)).toEqual([])
    }
  })
})
