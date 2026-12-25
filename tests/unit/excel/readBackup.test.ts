// @vitest-environment node
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../src/data/convert'
import { selectExportable } from '../../../src/excel/ledgerPlan'
import { project, type StoredDraft, type StoredEntry } from '../../../src/domain/entry'
import { toDraftDoc } from '../../../src/domain/receipt'
import { entrySchema, type Item } from '../../../src/domain/types'
import {
  backupFile,
  buildBackupWorkbook,
  DATA_PART_CHARS,
  DATA_SHEET,
  type BackupData,
} from '../../../src/excel/backup'
import { readBackup } from '../../../src/excel/readBackup'
import { item, ts } from '../../helpers/exportFixtures'
import { draftWith } from '../../helpers/receiptFixtures'

const toBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

const movement = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  type: 'إضافة',
  itemCode: 'SCR-01',
  qty: 5,
  businessDate: '2026-10-12',
  priceMinor: 1000,
  batchNo: 'LOT7',
  expiry: '2028-03',
  docNumber: null,
  reference: null,
  note: null,
  supplier: 'إيجي فيكس',
  source: { kind: 'receipt', id: 'r1' },
  substituteFor: null,
  reverses: null,
  reason: null,
  deviceId: 'dev',
  createdBy: 'owner',
  ...over,
})

const entry = (id: string, over: Record<string, unknown>): StoredEntry => ({
  ...entrySchema.parse({
    kind: 'receipt',
    businessDate: '2026-10-12',
    postedAt: ts(Date.UTC(2026, 9, 12, 9)),
    createdBy: 'owner',
    deviceId: 'dev',
    movements: [],
    ...over,
  }),
  id,
})

const ITEMS: Item[] = [
  item('SCR-01', { gtins: ['6221234567890'], priceSetAt: ts(Date.UTC(2026, 9, 1)) }),
  item('SCR-02', { priceMinor: 999, active: false }),
]

const RECEIPT = entry('r1', {
  movements: [movement('r1-L1')],
  receipt: { ...toDraftDoc(draftWith([])), lines: [] },
})
const CANCEL = entry('cancel-r1', {
  kind: 'cancel',
  target: 'r1',
  reason: 'اتكرر',
  postedAt: ts(Date.UTC(2026, 9, 13, 9)),
  movements: [
    movement('rev-r1-L1', { type: 'تسوية', qty: -5, reverses: 'r1-L1', reason: 'اتكرر' }),
  ],
})
const DRAFT: StoredDraft = {
  ...toDraftDoc(draftWith([])),
  status: 'draft',
  kind: 'receipt',
  id: 'r9',
}

type Stored = BackupData['stored']
function data(
  docs: Omit<Stored, 'settings'>,
  settings: Stored['settings'] = DEFAULT_SETTINGS,
): BackupData {
  const stored = { ...docs, settings }
  const p = project({ items: stored.items, entries: stored.entries, drafts: stored.drafts })
  return {
    items: p.items,
    movements: p.movements,
    receipts: p.receipts,
    issueBatches: p.issueBatches,
    counts: p.counts,
    stored,
  }
}

const FULL = data({ items: ITEMS, entries: [RECEIPT, CANCEL], drafts: [DRAFT] })

async function read(d: BackupData = FULL, edit?: (book: ExcelJS.Workbook) => void) {
  const file = await backupFile(d, '2026-10-12')
  if (!edit) return readBackup(toBuffer(file.bytes))
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(toBuffer(file.bytes))
  edit(book)
  return readBackup(toBuffer(new Uint8Array(await book.xlsx.writeBuffer())))
}

describe('readBackup', () => {
  it('reads back every item, with its hand-set price time, and no server stamp', async () => {
    const back = await read()
    expect(back.errors).toEqual([])
    expect(back.items.map((i) => i.code)).toEqual(['SCR-01', 'SCR-02'])
    expect(back.items[0]).toMatchObject({
      gtins: ['6221234567890'],
      priceSetAtMs: Date.UTC(2026, 9, 1),
    })
    expect(back.items[1]).toMatchObject({ priceMinor: 999, active: false, priceSetAtMs: null })
    expect(back.items[0]).not.toHaveProperty('updatedAt')
  })

  it('reads back every entry exactly, with the time it was posted', async () => {
    const back = await read()
    expect(back.entries.map((e) => [e.id, e.kind, e.postedAtMs])).toEqual([
      ['r1', 'receipt', Date.UTC(2026, 9, 12, 9)],
      ['cancel-r1', 'cancel', Date.UTC(2026, 9, 13, 9)],
    ])
    const { postedAt: _p, originalPostedAt: _o, id: _i, ...original } = RECEIPT
    const { postedAtMs: _pm, originalPostedAtMs: _om, id: _bi, ...restored } = back.entries[0]!
    expect(restored).toEqual(original)
  })

  it('reads back the small photos, and refuses one that is not a photo', async () => {
    const photo = {
      itemCode: 'SCR-01',
      version: 'v1',
      small: `data:image/jpeg;base64,${'A'.repeat(35_000)}`,
    }
    const withPhotos = (photos: (typeof photo)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, photos },
    })
    const back = await read(withPhotos([photo]))
    expect(back.errors).toEqual([])
    expect(back.photos).toEqual([photo])
    expect((await read()).photos).toEqual([])
    const bad = await read(withPhotos([{ ...photo, small: 'https://example.test/x.jpg' }]))
    expect(bad.errors).toEqual(['صورة الصنف SCR-01: البيانات مش سليمة.'])
  })

  it('reads back what was on the way, and refuses an order that makes no sense', async () => {
    const order = { itemCode: 'SCR-01', qty: 4, orderedOn: '2026-10-01', known: ['r1'] }
    const withOrders = (orders: (typeof order)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, orders },
    })
    const back = await read(withOrders([order]))
    expect(back.errors).toEqual([])
    expect(back.orders).toEqual([order])
    expect((await read()).orders).toEqual([])
    const bad = await read(withOrders([{ ...order, qty: 0 }]))
    expect(bad.errors).toEqual(['طلب الصنف SCR-01: البيانات مش سليمة.'])
  })

  it('reads back which receipts have photos of their invoice, and refuses one of no receipt', async () => {
    const page = { id: 'p1', receiptId: 'r1', fileId: 'p1', at: 5 }
    const withPages = (invoicePages: (typeof page)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, invoicePages },
    })
    expect((await read(withPages([page]))).invoicePages).toEqual([page])
    expect((await read()).invoicePages).toEqual([])
    const bad = await read(withPages([{ ...page, receiptId: '' }]))
    expect(bad.invoicePages).toEqual([])
    expect(bad.errors.join()).toContain('صورة فاتورة p1')
  })

  it('reads back which permits have photos of their signed paper, and refuses one of no permit', async () => {
    const page = { id: 's1', docId: 'r1', at: 5 }
    const withPages = (signedPages: (typeof page)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, signedPages },
    })
    expect((await read(withPages([page]))).signedPages).toEqual([page])
    expect((await read()).signedPages).toEqual([])
    const bad = await read(withPages([{ ...page, docId: '' }]))
    expect(bad.signedPages).toEqual([])
    expect(bad.errors.join()).toContain('صورة ورقة موقّعة s1')
  })

  it('reads back the settlements, and refuses one of no pieces', async () => {
    const closing = {
      id: 's1',
      receiptId: 'r1',
      itemCode: 'SCR-01',
      supplier: 'شركة',
      deliveryNo: 'D-1',
      kind: 'credit' as const,
      qty: 1,
      day: '2026-10-20',
      ref: 'CN-1',
    }
    const withRows = (settlements: (typeof closing)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, settlements },
    })
    expect((await read(withRows([closing]))).settlements).toEqual([closing])
    expect((await read()).settlements).toEqual([])
    expect((await read(withRows([{ ...closing, qty: 0 }]))).settlements).toEqual([])
  })

  it('reads back the weekly comparisons, and refuses one that makes no sense', async () => {
    const week = { id: '2026-12-19', day: '2026-12-22', total: 97, matched: 95, moved: 12 }
    const withRows = (parityWeeks: (typeof week)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, parityWeeks },
    })
    const back = await read(withRows([week]))
    expect(back.errors).toEqual([])
    expect(back.parityWeeks).toEqual([week])
    expect((await read()).parityWeeks).toEqual([])
    const bad = await read(withRows([{ ...week, total: -1 }]))
    expect(bad.errors).toEqual(['مقارنة أسبوع 2026-12-19: البيانات مش سليمة.'])
  })

  it('reads back the orders that are over, and refuses one that makes no sense', async () => {
    const over = {
      id: 'SCR-01_2026-10-01',
      itemCode: 'SCR-01',
      qty: 4,
      orderedOn: '2026-10-01',
      known: ['r1'],
      closedOn: '2026-10-20',
      gaveUp: true,
    }
    const withPast = (pastOrders: (typeof over)[]) => ({
      ...FULL,
      stored: { ...FULL.stored, pastOrders },
    })
    const back = await read(withPast([over]))
    expect(back.errors).toEqual([])
    expect(back.pastOrders).toEqual([over])
    expect((await read()).pastOrders).toEqual([])
    const bad = await read(withPast([{ ...over, qty: 0 }]))
    expect(bad.pastOrders).toEqual([])
    expect(bad.errors[0]).toContain('طلب قديم SCR-01_2026-10-01')
  })

  it('reads back the kits, and refuses one with nothing in it', async () => {
    const kit = { id: 'k1', name: 'طقم فخذ', lines: [{ itemCode: 'SCR-01', qty: 6 }] }
    const withKits = (kits: (typeof kit)[]) => ({ ...FULL, stored: { ...FULL.stored, kits } })
    const back = await read(withKits([kit]))
    expect(back.errors).toEqual([])
    expect(back.kits).toEqual([kit])
    expect((await read()).kits).toEqual([])
    const bad = await read(withKits([{ ...kit, lines: [] }]))
    expect(bad.kits).toEqual([])
    expect(bad.errors.join()).toContain('الطقم k1')
  })

  it('reads back a stock count, open or posted', async () => {
    const lines = [
      {
        itemCode: 'SCR-01',
        countedQty: 3,
        bookQty: 5,
        bookMoves: 1,
        bookSum: 1,
        priceMinor: 100,
        countedAtMs: 7,
        reason: null,
      },
    ]
    const count = { businessDate: '2026-10-11', scope: '', lines }
    const posted = entry('k1', { kind: 'count', movements: [], count })
    const open: StoredDraft = {
      ...count,
      lines: { phone: { 'SCR-01': lines[0]! } },
      kind: 'count',
      status: 'draft',
      id: 'k2',
    }
    const back = await read(data({ items: ITEMS, entries: [posted], drafts: [open] }))
    expect(back.errors).toEqual([])
    expect(back.entries[0]?.count).toEqual(count)
    expect(back.drafts).toEqual([open])
  })

  it('reads back drafts', async () => {
    expect((await read()).drafts.map((d) => [d.id, d.kind])).toEqual([['r9', 'receipt']])
  })

  it('reads back the settings, so rows already pasted into Excel are not offered again', async () => {
    const docs = { items: ITEMS, entries: [RECEIPT], drafts: [] }
    const at = Date.UTC(2026, 9, 12)
    const back = await read(
      data(docs, {
        ...DEFAULT_SETTINGS,
        coverageMonths: 2,
        lastLedgerExportedIds: ['r1-L1'],
        lastLedgerExportAt: ts(at),
        workbookImport: { importedAt: ts(at), movementCount: 232, fileName: 'a.xlsx' },
      }),
    )
    expect(back.errors).toEqual([])
    expect(back.settings).toEqual({
      coverageMonths: 2,
      defaultReorder: 5,
      lastLedgerExportedIds: ['r1-L1'],
      lastLedgerExportAtMs: at,
      workbookImport: { importedAtMs: at, movementCount: 232, fileName: 'a.xlsx' },
    })
    const { movements } = data(docs)
    expect(selectExportable(movements, [])).toHaveLength(1)
    expect(selectExportable(movements, back.settings?.lastLedgerExportedIds ?? [])).toEqual([])
  })

  it('still reads a backup made before settings were kept', async () => {
    const back = await read(FULL, (book) => {
      const sheet = book.getWorksheet(DATA_SHEET)!
      sheet.spliceRows(sheet.rowCount, 1)
    })
    expect(back.errors).toEqual([])
    expect(back.settings).toBeNull()
    expect(back.entries).toHaveLength(2)
  })

  it('splits a long entry over several rows and joins it back', async () => {
    const many = Array.from({ length: 300 }, (_, i) => movement(`big-L${i + 1}`))
    const big = entry('big', { movements: many, receipt: RECEIPT.receipt })
    const back = await read(data({ items: ITEMS, entries: [big], drafts: [] }))
    expect(JSON.stringify(big).length).toBeGreaterThan(DATA_PART_CHARS)
    expect(back.errors).toEqual([])
    expect(back.entries[0]?.movements).toHaveLength(300)
  })

  it('says when it was made, and has no doubt about a file as it was written', async () => {
    const back = readBackup(
      toBuffer(new Uint8Array(await buildBackupWorkbook(FULL, 77).xlsx.writeBuffer())),
    )
    expect(back.manifest).toEqual({
      madeAtMs: 77,
      counts: { item: 2, entry: 2, draft: 1, settings: 1 },
    })
    expect(back.doubts).toEqual([])
  })

  it('keeps a space at the very place where a long text is cut', async () => {
    const at = JSON.stringify({ ...item('SCR-01'), note: '' }).length
    const long = item('SCR-01', { nameEn: 'a '.repeat(DATA_PART_CHARS + at) })
    const back = await read(data({ items: [long], entries: [], drafts: [] }))
    expect(back.errors).toEqual([])
    expect(back.doubts).toEqual([])
    expect(back.items[0]?.nameEn).toBe(long.nameEn)
  })

  it('names what is missing, and what was edited though it can still be read', async () => {
    const back = await read(FULL, (book) => {
      const sheet = book.getWorksheet(DATA_SHEET)!
      sheet.eachRow((row) => {
        const cell = row.getCell(4)
        if (row.getCell(2).value === 'r1')
          cell.value = String(cell.value).replace('"qty":5', '"qty":9')
      })
      sheet.spliceRows(3, 1)
    })
    expect(back.errors).toEqual([])
    expect(back.doubts).toEqual([
      'الأصناف: المفروض 2، والموجود في الملف 1.',
      'المستند r1: اتغيّر بعد ما النسخة اتعملت.',
    ])
    expect(back.itemless).toEqual(['SCR-01'])
  })

  it('refuses a document that lost a middle part, though the rest reads as JSON', async () => {
    // Every movement has a long note, so that the cuts fall inside the notes.
    const many = Array.from({ length: 12 }, (_, i) =>
      movement(`big-L${i + 1}`, { note: 'ن'.repeat(DATA_PART_CHARS) }),
    )
    const big = entry('big', { movements: many })
    const back = await read(data({ items: ITEMS, entries: [big], drafts: [] }), (book) => {
      const sheet = book.getWorksheet(DATA_SHEET)!
      sheet.eachRow((row) => {
        if (row.getCell(2).value === 'big' && row.getCell(3).value === 5)
          row.getCell(1).value = null
      })
    })
    expect(back.errors).toEqual(['المستند big: البيانات مقطوعة أو متعدّلة.'])
  })

  it('leaves out a cancel whose document is among the lost rows, and says so', async () => {
    const back = await read(FULL, (book) => {
      const sheet = book.getWorksheet(DATA_SHEET)!
      sheet.eachRow((row) => {
        if (row.getCell(2).value === 'r1') row.getCell(1).value = null
      })
    })
    expect(back.errors).toEqual([])
    expect(back.entries).toEqual([])
    expect(back.doubts.join()).toContain('المستندات: المفروض 2، والموجود في الملف 1')
    expect(back.doubts.join()).toContain('cancel-r1')
  })

  it('gives back text that a cell would change', async () => {
    const nameEn = `_x0041_ \u007f ${'😀'.repeat(DATA_PART_CHARS)}`
    const back = await read(data({ items: [item('SCR-01', { nameEn })], entries: [], drafts: [] }))
    expect(back.doubts).toEqual([])
    expect(back.items[0]?.nameEn).toBe(nameEn)
  })

  it('does not know whether a file made before this is whole, and doubts nothing in it', async () => {
    const back = await read(FULL, (book) => {
      const sheet = book.getWorksheet(DATA_SHEET)!
      sheet.getCell('D2').value = '{}'
      sheet.eachRow((row) => (row.getCell(5).value = null))
    })
    expect(back.errors).toEqual([])
    expect(back.doubts).toEqual([])
    expect(back.manifest).toBeNull()
  })

  it('refuses a file that is not a backup of this app', async () => {
    const back = await read(FULL, (book) => book.removeWorksheet(book.getWorksheet(DATA_SHEET)!.id))
    expect(back.errors[0]).toContain(DATA_SHEET)
    expect(back.entries).toEqual([])
  })

  it('reports an edited row by its document, and restores nothing', async () => {
    const back = await read(FULL, (book) => {
      const sheet = book.getWorksheet(DATA_SHEET)!
      sheet.eachRow((row) => {
        if (row.getCell(2).value === 'r1') row.getCell(4).value = '{"kind":"receipt"'
      })
    })
    expect(back.errors[0]).toContain('r1')
    expect(back.errors.length).toBeGreaterThan(0)
  })

  it('reports a cancel whose target is not in the file', async () => {
    const back = await read(data({ items: ITEMS, entries: [CANCEL], drafts: [] }))
    expect(back.errors).toEqual([expect.stringContaining('cancel-r1')])
  })
})
