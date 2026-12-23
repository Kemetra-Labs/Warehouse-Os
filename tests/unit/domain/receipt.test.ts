import { describe, expect, it } from 'vitest'
import { cairoToday, expiryEndDay } from '../../../src/domain/dates'
import {
  findDuplicateDelivery,
  repeatedDeliveries,
  lineValueMinor,
  newDraft,
  newLine,
  previewPost,
  priceChanged,
  receiptTotalMinor,
  toDraftDoc,
  toPostBatch,
  validateForPost,
  type PostContext,
  type PostItem,
  type ReceiptDraft,
  type ValidationContext,
} from '../../../src/domain/receipt'
import { receiptSchema, type ReceiptLine } from '../../../src/domain/types'

const TODAY = '2026-10-12'

function line(over: Partial<ReceiptLine> = {}): ReceiptLine {
  return {
    ...newLine(1),
    itemCode: 'SCR-01',
    invoicedQty: 10,
    countedQty: 10,
    priceMinor: 1000,
    prevPriceMinor: 1000,
    ...over,
  }
}

function draft(lines: ReceiptLine[] = [line()], over: Partial<ReceiptDraft> = {}): ReceiptDraft {
  return {
    ...newDraft(TODAY),
    supplier: 'الهيئة',
    deliveryNo: 'D-1',
    invoiceNo: 'INV-1',
    lines,
    ...over,
  }
}

const vctx = (over: Partial<ValidationContext> = {}): ValidationContext => ({
  today: TODAY,
  existing: [],
  selfId: 'r1',
  ...over,
})

function item(code: string, over: Partial<PostItem> = {}): PostItem {
  return { code, priceMinor: 1000, gtins: [], ...over }
}

const pctx = (over: Partial<PostContext> = {}): PostContext => ({
  id: 'r1',
  items: [item('SCR-01'), item('SCR-02', { priceMinor: 500 })],
  uid: 'owner',
  deviceId: 'dev-1',
  ...over,
})

const codes = (d: ReceiptDraft, ctx = vctx()): string[] =>
  validateForPost(d, ctx).map((i) => i.code)

describe('validateForPost', () => {
  it('passes a clean draft', () => {
    expect(validateForPost(draft(), vctx())).toEqual([])
  })

  it('blocks an empty receipt', () => {
    expect(codes(draft([]))).toEqual(['no-lines'])
  })

  it('blocks unresolved lines, with Arabic text and the line number', () => {
    const issues = validateForPost(
      draft([line({ itemCode: null, scannedGtin: '6221234567891' })]),
      vctx(),
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'unresolved', line: 1 })
    expect(issues[0]?.message).toMatch(/[؀-ۿ]/)
  })

  it('requires a difference reason when counted differs from invoiced', () => {
    expect(codes(draft([line({ countedQty: 8 })]))).toEqual(['diff-reason'])
    expect(codes(draft([line({ countedQty: 8, diffReason: '  ' })]))).toEqual(['diff-reason'])
    expect(codes(draft([line({ countedQty: 8, diffReason: 'نقص' })]))).toEqual([])
    expect(codes(draft([line({ countedQty: 12, diffReason: 'زيادة' })]))).toEqual([])
  })

  it('accepts counted 0 with a reason next to a line that arrived', () => {
    const missing = line({ countedQty: 0, diffReason: 'لم يصل' })
    expect(codes(draft([line(), missing]))).toEqual([])
  })

  it('refuses a receipt where nothing at all arrived', () => {
    const missing = line({ countedQty: 0, diffReason: 'لم يصل' })
    expect(codes(draft([missing]))).toEqual(['nothing-received'])
    expect(codes(draft([missing, missing]))).toEqual(['nothing-received'])
  })

  it('an expired batch never blocks posting; a note is optional', () => {
    expect(codes(draft([line({ expiry: '2026-10-11' })]))).toEqual([])
    expect(codes(draft([line({ expiry: '2026-09' })]))).toEqual([])
    expect(codes(draft([line({ expiry: null })]))).toEqual([])
    expect(codes(draft([line({ expiry: '2026-09', expiredReason: 'مستلم بموافقة' })]))).toEqual([])
  })

  it('does not flag an expiry on or after the business date', () => {
    expect(codes(draft([line({ expiry: '2026-10-12' })]))).toEqual([])
    expect(codes(draft([line({ expiry: '2026-10' })]))).toEqual([]) // month end is 31st
    expect(codes(draft([line({ expiry: '2028-01' })]))).toEqual([])
  })

  it('rejects an expiry that is not a date', () => {
    expect(codes(draft([line({ expiry: '12/2028' })]))).toEqual(['bad-expiry'])
  })

  it('compares an old expiry against the receipt business date, not today', () => {
    const d = draft([line({ expiry: '2026-09-30' })], { businessDate: '2026-09-29' })
    expect(codes(d)).toEqual([])
  })

  it('rejects a business date in the future (Cairo day)', () => {
    expect(codes(draft([line()], { businessDate: '2026-10-13' }))).toEqual(['future-date'])
    expect(codes(draft([line()], { businessDate: TODAY }))).toEqual([])
  })

  it('rejects a malformed business date', () => {
    expect(codes(draft([line()], { businessDate: '' }))).toEqual(['bad-date'])
  })

  it('rejects a zero or negative invoiced quantity and a negative counted quantity', () => {
    expect(codes(draft([line({ invoicedQty: 0, countedQty: 0 })]))).toEqual(['invoiced-qty'])
    expect(codes(draft([line({ invoicedQty: -1, countedQty: -1 })]))).toContain('invoiced-qty')
    expect(codes(draft([line({ countedQty: -2, diffReason: 'x' })]))).toEqual(['counted-qty'])
  })

  it('refuses a duplicate delivery number and returns the existing id (FR-030b)', () => {
    const existing = [
      { id: 'old', deliveryNo: 'D-1', supplier: 'الهيئة', status: 'posted' as const },
      { id: 'other', deliveryNo: 'D-2', supplier: 'الهيئة', status: 'draft' as const },
    ]
    const issues = validateForPost(draft(), vctx({ existing }))
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'duplicate-delivery', existingId: 'old' })
  })

  it('does not count the receipt itself as a duplicate, and ignores case and spaces', () => {
    const self = [{ id: 'r1', deliveryNo: 'D-1', supplier: 'الهيئة', status: 'draft' as const }]
    expect(codes(draft(), vctx({ existing: self }))).toEqual([])
    const other = [{ id: 'x', deliveryNo: ' d-1 ', supplier: 'الهيئة', status: 'draft' as const }]
    expect(codes(draft(), vctx({ existing: other }))).toEqual(['duplicate-delivery'])
  })

  it('reports every problem with its line', () => {
    const d = draft([
      line({ n: 1, itemCode: null }),
      line({ n: 2, countedQty: 1 }),
      line({ n: 3, invoicedQty: 0, countedQty: 0 }),
    ])
    const issues = validateForPost(d, vctx())
    expect(issues.map((i) => [i.code, i.line])).toEqual([
      ['unresolved', 1],
      ['diff-reason', 2],
      ['invoiced-qty', 3],
    ])
  })
})

describe('findDuplicateDelivery', () => {
  const note = (deliveryNo: string, supplier = 'شركة س') => ({ deliveryNo, supplier })
  const existing = [
    { id: 'old', deliveryNo: '555', supplier: 'شركة س', status: 'posted' as const },
    { id: 'gone', deliveryNo: '777', supplier: 'شركة س', status: 'cancelled' as const },
  ]
  it('finds a draft or posted receipt by delivery number', () => {
    expect(findDuplicateDelivery(existing, note(' 555 '))?.id).toBe('old')
  })
  it('matches Arabic digits, inner spaces, direction marks and letter case', () => {
    const known = [
      { id: 'old', deliveryNo: 'dn 1234', supplier: 'شركة س', status: 'posted' as const },
    ]
    for (const typed of ['DN١٢٣٤', 'DN۱۲۳۴', ' dn 12 34 ', '\u200fDN1234\u200e']) {
      expect(findDuplicateDelivery(known, note(typed))?.id, typed).toBe('old')
    }
    expect(findDuplicateDelivery(known, note('DN١٢٣٥'))).toBeNull()
  })
  it('takes the number of another company, however the same one is spelled', () => {
    expect(findDuplicateDelivery(existing, note('555', 'شركة ص'))).toBeNull()
    for (const same of [' شركه  س ', 'شركة س\u200f']) {
      expect(findDuplicateDelivery(existing, note('555', same))?.id, same).toBe('old')
    }
  })
  it('is sure only when both name the same company, or neither names one', () => {
    expect(findDuplicateDelivery(existing, note('555', ' '))).toBeNull()
    const blank = { id: 'blank', deliveryNo: '555', supplier: '', status: 'draft' as const }
    expect(findDuplicateDelivery([blank], note('555'))).toBeNull()
    expect(findDuplicateDelivery([blank], note('555', ''))?.id).toBe('blank')
  })
  it('lets a cancelled delivery note be received again', () => {
    expect(findDuplicateDelivery(existing, note('777'))).toBeNull()
  })
  it('ignores an empty number and the excluded id', () => {
    expect(findDuplicateDelivery(existing, note('  '))).toBeNull()
    expect(findDuplicateDelivery(existing, note('555'), 'old')).toBeNull()
  })
})

describe('toPostBatch', () => {
  it('writes one إضافة movement per line with id {id}-L{n} and the counted quantity', () => {
    const d = draft([
      line({
        n: 1,
        countedQty: 8,
        diffReason: 'نقص',
        priceMinor: 1100,
        batchNo: 'B1',
        expiry: '2028-01',
      }),
      line({ n: 2, itemCode: 'SCR-02', invoicedQty: 4, countedQty: 4, priceMinor: 520 }),
    ])
    const { movements } = toPostBatch(d, pctx())
    expect(movements.map((m) => m.id)).toEqual(['r1-L1', 'r1-L2'])
    expect(movements[0]?.data).toMatchObject({
      type: 'إضافة',
      itemCode: 'SCR-01',
      qty: 8,
      priceMinor: 1100,
      batchNo: 'B1',
      expiry: '2028-01',
      businessDate: TODAY,
      docNumber: 'D-1',
      reference: 'INV-1',
      supplier: 'الهيئة',
      source: { kind: 'receipt', id: 'r1' },
      deviceId: 'dev-1',
      createdBy: 'owner',
      reverses: null,
      substituteFor: null,
    })
    expect(movements[1]?.data.qty).toBe(4)
  })

  it('writes no movement for a line with counted 0, and keeps it on the receipt', () => {
    const d = draft([
      line({ n: 1, countedQty: 0, diffReason: 'لم يصل' }),
      line({ n: 2, itemCode: 'SCR-02', invoicedQty: 3, countedQty: 3 }),
    ])
    const batch = toPostBatch(d, pctx())
    expect(batch.movements.map((m) => m.id)).toEqual(['r1-L2'])
    // The receipt document itself keeps every line, counted 0 included.
    expect(toDraftDoc(d).lines[0]).toMatchObject({
      invoicedQty: 10,
      countedQty: 0,
      diffReason: 'لم يصل',
    })
  })

  it('plans no price write: the price in use is derived from the ledger', () => {
    const d = draft([line({ priceMinor: 1100, prevPriceMinor: 1000 })])
    const batch = toPostBatch(d, pctx())
    expect(Object.keys(batch).sort()).toEqual(['gtinLinks', 'movements', 'warnings'])
    expect(batch.movements[0]?.data.priceMinor).toBe(1100)
    expect(batch.gtinLinks).toEqual([])
  })

  it('keeps one movement per line when an item appears twice, each with its own price', () => {
    const d = draft([
      line({ n: 1, priceMinor: 1100 }),
      line({ n: 2, priceMinor: 1200, batchNo: 'B2' }),
    ])
    const batch = toPostBatch(d, pctx())
    expect(batch.movements.map((m) => m.data.priceMinor)).toEqual([1100, 1200])
  })

  it('links a scanned GTIN to the resolved item', () => {
    const d = draft([line({ scannedGtin: '6221234567891', priceMinor: 1000 })])
    const batch = toPostBatch(d, pctx())
    expect(batch.gtinLinks).toEqual([{ code: 'SCR-01', addGtins: ['6221234567891'] }])
    expect(batch.warnings).toEqual([])
  })

  it('does not link a GTIN the item already holds', () => {
    const ctx = pctx({ items: [item('SCR-01', { gtins: ['6221234567891'] })] })
    const batch = toPostBatch(draft([line({ scannedGtin: '6221234567891' })]), ctx)
    expect(batch.gtinLinks).toEqual([])
  })

  it('warns when another item already holds the GTIN, and still links it to the chosen item', () => {
    const ctx = pctx({
      items: [item('SCR-01'), item('SCR-02', { gtins: ['6221234567891'] })],
    })
    const batch = toPostBatch(draft([line({ scannedGtin: '6221234567891' })]), ctx)
    expect(batch.warnings).toEqual([
      expect.objectContaining({ kind: 'gtin-held', line: 1, heldBy: ['SCR-02'] }),
    ])
    expect(batch.gtinLinks[0]?.addGtins).toEqual(['6221234567891'])
  })

  it('skips a GTIN the item schema cannot hold (14 digits) with a warning', () => {
    const batch = toPostBatch(draft([line({ scannedGtin: '16221234567897' })]), pctx())
    expect(batch.gtinLinks).toEqual([])
    expect(batch.warnings[0]).toMatchObject({ kind: 'gtin-unsupported', line: 1 })
  })

  it('does not link a mistyped GTIN (wrong check digit), and says so', () => {
    const batch = toPostBatch(draft([line({ scannedGtin: '6221234567890' })]), pctx())
    expect(batch.gtinLinks).toEqual([])
    expect(batch.warnings).toEqual([expect.objectContaining({ kind: 'gtin-checksum', line: 1 })])
  })

  it('warns about a received line at price 0, not about one that never arrived', () => {
    const d = draft([
      line({ n: 1, priceMinor: 0 }),
      line({ n: 2, priceMinor: 0, countedQty: 0, diffReason: 'لم يصل' }),
    ])
    expect(toPostBatch(d, pctx()).warnings).toEqual([
      expect.objectContaining({ kind: 'zero-price', line: 1 }),
    ])
  })

  it('links one GTIN once even when two lines scan it', () => {
    const d = draft([
      line({ n: 1, scannedGtin: '6221234567891' }),
      line({ n: 2, scannedGtin: '6221234567891', batchNo: 'B2' }),
    ])
    expect(toPostBatch(d, pctx()).gtinLinks[0]?.addGtins).toEqual(['6221234567891'])
  })

  it('links nothing for a line resolved by authority code (FR-017)', () => {
    const d = draft([line({ authorityCode: '70000409', scannedGtin: null })])
    const batch = toPostBatch(d, pctx())
    expect(batch.gtinLinks).toEqual([])
    expect(batch.warnings).toEqual([])
  })

  it('throws on a line that cannot be posted (unresolved or unknown item)', () => {
    expect(() => toPostBatch(draft([line({ itemCode: null })]), pctx())).toThrow()
    expect(() => toPostBatch(draft([line({ itemCode: 'ZZZ-99' })]), pctx())).toThrow()
  })

  it('does not mutate its inputs', () => {
    const d = draft([line({ priceMinor: 1100, scannedGtin: '6221234567891' })])
    const snapshot = JSON.stringify(d)
    const ctx = pctx()
    const ctxSnapshot = JSON.stringify(ctx)
    toPostBatch(d, ctx)
    expect(JSON.stringify(d)).toBe(snapshot)
    expect(JSON.stringify(ctx)).toBe(ctxSnapshot)
  })
})

describe('draft model and round trip', () => {
  it('validates and round-trips the header and line fields of FR-030', () => {
    const d = draft(
      [
        line({
          scannedGtin: '6221234567891',
          authorityCode: '70000409',
          mfgDate: '2026-01-15',
          batchNo: 'B7',
          expiry: '2028-01',
          priceMinor: 1100,
          prevPriceMinor: 1000,
          expiredReason: null,
        }),
      ],
      { invoiceDate: '2026-10-01', supplyRequestNo: 'SR-9', supplyOrderNo: 'SO-3' },
    )
    const doc = toDraftDoc(d)
    expect(doc).toMatchObject({
      status: 'draft',
      invoiceDate: '2026-10-01',
      supplyRequestNo: 'SR-9',
      supplyOrderNo: 'SO-3',
      postedAt: null,
      cancelledAt: null,
      cancelReason: null,
    })
    const parsed = receiptSchema.parse(doc)
    expect(parsed.lines[0]).toMatchObject({
      authorityCode: '70000409',
      mfgDate: '2026-01-15',
      scannedGtin: '6221234567891',
    })
    expect(parsed.invoiceDate).toBe('2026-10-01')
  })

  it('fills the new optional fields with null when parsing an older document', () => {
    const parsed = receiptSchema.parse({
      status: 'draft',
      supplier: 's',
      deliveryNo: 'd',
      invoiceNo: 'i',
      businessDate: TODAY,
      lines: [
        {
          n: 1,
          itemCode: null,
          scannedGtin: null,
          batchNo: null,
          expiry: null,
          invoicedQty: 1,
          countedQty: 1,
          priceMinor: 0,
          prevPriceMinor: 0,
          diffReason: null,
        },
      ],
    })
    expect(parsed.invoiceDate).toBeNull()
    expect(parsed.lines[0]?.authorityCode).toBeNull()
    expect(parsed.lines[0]?.mfgDate).toBeNull()
  })

  it('newLine numbers lines and prefills nothing risky', () => {
    expect(newLine(3)).toMatchObject({ n: 3, itemCode: null, countedQty: 0, invoicedQty: 0 })
  })

  it('priceChanged flags a price different from the previous one (FR-031)', () => {
    expect(priceChanged(line({ priceMinor: 1100, prevPriceMinor: 1000 }))).toBe(true)
    expect(priceChanged(line({ priceMinor: 1000, prevPriceMinor: 1000 }))).toBe(false)
    expect(priceChanged(line({ itemCode: null, priceMinor: 1, prevPriceMinor: 0 }))).toBe(false)
  })
})

describe('totals', () => {
  it('values a line by the counted quantity (default) or the invoiced one', () => {
    const l = line({ invoicedQty: 10, countedQty: 8, priceMinor: 250 })
    expect(lineValueMinor(l)).toBe(2000)
    expect(lineValueMinor(l, 'invoiced')).toBe(2500)
  })
  it('sums the receipt', () => {
    const lines = [
      line({ countedQty: 2, priceMinor: 100 }),
      line({ countedQty: 3, priceMinor: 50 }),
    ]
    expect(receiptTotalMinor(lines)).toBe(350)
    expect(receiptTotalMinor([])).toBe(0)
  })
})

describe('dates', () => {
  it('cairoToday uses the Cairo calendar day', () => {
    // 22:30 UTC on 11 Oct is 01:30 on 12 Oct in Cairo (UTC+3 in October? UTC+2 or +3: both roll over).
    expect(cairoToday(new Date('2026-10-11T22:30:00Z'))).toBe('2026-10-12')
    expect(cairoToday(new Date('2026-10-11T10:00:00Z'))).toBe('2026-10-11')
  })
  it('expiryEndDay maps a month to its last day and rejects junk', () => {
    expect(expiryEndDay('2028-02')).toBe('2028-02-29')
    expect(expiryEndDay('2026-10-05')).toBe('2026-10-05')
    expect(expiryEndDay('2026-13')).toBeNull()
    expect(expiryEndDay('x')).toBeNull()
  })
  it('expiryEndDay rejects a day that does not exist, so the receipt cannot post', () => {
    for (const expiry of ['2027-13-45', '2027-02-30', '2027-02-29']) {
      expect(expiryEndDay(expiry), expiry).toBeNull()
      expect(validateForPost(draft([line({ expiry })]), vctx()).map((i) => i.code)).toContain(
        'bad-expiry',
      )
    }
    expect(expiryEndDay('2028-02-29')).toBe('2028-02-29')
  })
})

describe('previewPost (FR-033: warn before posting)', () => {
  it('asks about an item as one number over its lines, and says when it is the invoice', () => {
    const items = [item('SCR-01')]
    const usual = new Map([['SCR-01', 5]])
    const asked = (lines: ReceiptLine[]) =>
      previewPost(draft(lines), { ...vctx(), items, usual }).warnings.map((w) => w.message)
    const two = [
      line({ n: 1, invoicedQty: 12, countedQty: 12 }),
      line({ n: 2, invoicedQty: 12, countedQty: 12 }),
    ]
    expect(asked(two)).toEqual([
      'السطور 1، 2: 24 قطعة من صنف واحد، وأكبر استلام قبل كده للصنف ده 5. اتأكد من الرقم',
    ])
    const short = line({ n: 1, invoicedQty: 200, countedQty: 20, diffReason: 'ناقص' })
    expect(asked([short])[0]).toContain('السطر 1: 200 قطعة في الفاتورة،')
    expect(asked([line({ n: 1, invoicedQty: 20, countedQty: 20 })])).toEqual([])
  })

  it('returns the issues and the gtin warnings without throwing on unresolved lines', () => {
    const items = [item('SCR-01'), item('SCR-02', { gtins: ['6221234567891'] })]
    const d = draft([
      line({ n: 1, scannedGtin: '6221234567891' }),
      line({ n: 2, itemCode: null, scannedGtin: '6221111111111' }),
    ])
    const p = previewPost(d, { ...vctx(), items })
    expect(p.issues.map((i) => i.code)).toEqual(['unresolved'])
    expect(p.warnings).toEqual([expect.objectContaining({ kind: 'gtin-held', line: 1 })])
  })

  it('asks before a number held under another name or none, naming all who hold it', () => {
    const items = [item('SCR-01')]
    const held = (id: string, supplier: string) =>
      ({ id, deliveryNo: 'D-1', supplier, status: 'posted' }) as const
    const existing = [held('x', 'شركة ص'), held('y', 'شركة ع'), held('z', '')]
    const of = (supplier: string, known: ValidationContext['existing'] = existing) =>
      previewPost(draft([line()], { supplier }), { ...vctx({ existing: known }), items })

    expect(of('شركة س').issues).toEqual([])
    expect(of('شركة س').warnings.map((w) => w.kind)).toEqual(['number-elsewhere'])
    expect(of('شركة س').warnings[0]?.message).toContain('(شركة ص، شركة ع، إذن من غير اسم شركة)')
    expect(of('شركة ص').issues.map((i) => i.code)).toEqual(['duplicate-delivery'])

    // No company here: it cannot be told apart, so it waits for one, and says so.
    const blank = of('', [held('x', 'شركة ص')])
    expect(blank.issues.map((i) => i.code)).toEqual(['duplicate-delivery'])
    expect(blank.issues[0]?.message).toContain('اكتب اسمها')
    expect(blank.warnings.map((w) => w.kind)).toEqual(['no-supplier'])
  })

  it('says when the company or the delivery number is missing, without blocking', () => {
    const items = [item('SCR-01')]
    const kinds = (over: Partial<ReceiptDraft>): string[] =>
      previewPost(draft([line()], over), { ...vctx(), items }).warnings.map((w) => w.kind)
    expect(kinds({})).toEqual([])
    expect(kinds({ supplier: ' ', deliveryNo: '' })).toEqual(['no-supplier', 'no-delivery-no'])
    expect(codes(draft([line()], { supplier: '', deliveryNo: '' }))).toEqual([])
  })
})

describe('names with invisible marks', () => {
  const held = { id: 'x', deliveryNo: 'D-1', supplier: 'شركة س', status: 'posted' } as const

  it('a mark inside a name does not make another company', () => {
    const typed = { deliveryNo: 'D-1', supplier: 'شر\u200fكه س.' }
    expect(findDuplicateDelivery([held], typed)?.id).toBe('x')
  })

  it('a company of marks only is no company', () => {
    const { issues, warnings } = previewPost(draft([line()], { supplier: '\u200f' }), {
      ...vctx({ existing: [held] }),
      items: [item('SCR-01')],
    })
    expect(issues.map((i) => i.code)).toEqual(['duplicate-delivery'])
    expect(warnings.map((w) => w.kind)).toEqual(['no-supplier'])
  })
})

describe('repeatedDeliveries', () => {
  const posted = (id: string, supplier: string, counted: number, day = '2026-10-12') => ({
    id,
    supplier,
    deliveryNo: ' D-1',
    invoiceNo: 'INV-1',
    status: 'posted' as const,
    businessDate: day,
    lines: [line({ countedQty: counted })],
  })
  const ids = (rows: Parameters<typeof repeatedDeliveries>[0]) =>
    repeatedDeliveries(rows).map((d) => d.receipts.map((r) => r.id))

  it('tells one company posting a number twice, whatever was counted, the oldest first', () => {
    expect(ids([posted('b', 'شركه س', 4, '2026-10-13'), posted('a', 'شركة س', 5)])).toEqual([
      ['a', 'b'],
    ])
  })

  it('tells the same pieces under another name or none, and joins all that belong together', () => {
    expect(ids([posted('a', 'شركة س', 5), posted('b', '', 5)])).toEqual([['a', 'b']])
    const three = [posted('a', 'شركة س', 5), posted('b', 'شركة ص', 4), posted('c', 'شركة ص', 5)]
    expect(ids(three)).toEqual([['a', 'b', 'c']])
  })

  it('compares the pieces per item, however they are split into lines', () => {
    const split = [
      line({ countedQty: 3 }),
      line({ countedQty: 2 }),
      line({ itemCode: 'X', countedQty: 0 }),
    ]
    expect(ids([posted('a', 'شركة س', 5), { ...posted('b', '', 5), lines: split }])).toEqual([
      ['a', 'b'],
    ])
  })

  it('leaves two companies with the same pieces alone when their invoices differ or are missing', () => {
    const [a, b] = [posted('a', 'شركة س', 5), posted('b', 'شركة ص', 5)]
    expect(ids([a, { ...b, invoiceNo: 'INV-2' }])).toEqual([])
    expect(ids([a, b].map((r) => ({ ...r, invoiceNo: '' })))).toEqual([])
  })

  it('leaves two companies with one number, cancelled receipts and blank numbers alone', () => {
    expect(ids([posted('a', 'شركة س', 5), posted('b', 'شركة ص', 4)])).toEqual([])
    const [a, b] = [posted('a', 'شركة س', 5), posted('b', 'شركة س', 5)]
    expect(ids([a, { ...b, status: 'cancelled' as const }])).toEqual([])
    expect(ids([a, b].map((r) => ({ ...r, deliveryNo: ' ' })))).toEqual([])
  })
})
