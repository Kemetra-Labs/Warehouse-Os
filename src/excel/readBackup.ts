import * as XLSX from 'xlsx'
import { z } from 'zod'
import {
  draftSchema,
  entrySchema,
  itemSchema,
  settingsSchema,
  type DraftDoc,
} from '../domain/types'
import { invoicePageSchema, type InvoicePage } from '../domain/invoicePages'
import { kitSchema, type Kit } from '../domain/kits'
import { parityWeekSchema, type ParityWeek } from '../domain/parityWeeks'
import { orderSchema, pastOrderSchema, type Order, type PastOrder } from '../domain/orders'
import { settlementSchema, type Settlement } from '../domain/missing'
import { smallPhotoSchema, type SmallPhoto } from '../domain/photos'
import { signedPageSchema, type SignedPage } from '../domain/signedPapers'
import { DATA_FORMAT, DATA_SHEET } from './backup'
import { manifestSchema, rowMark, type Manifest } from './backupCheck'
import { cellAt, lastRow, textOf } from './cells'

/** An item as the backup keeps it: every stored field, the hand-set price time in ms. */
const backupItemSchema = itemSchema
  .omit({ updatedAt: true, priceSetAt: true })
  .extend({ priceSetAtMs: z.number().nullable().default(null) })
export type BackupItem = z.infer<typeof backupItemSchema>

/** An entry as the backup keeps it: every stored field, its times in ms. */
const backupEntrySchema = entrySchema.omit({ postedAt: true, originalPostedAt: true }).extend({
  id: z.string().min(1),
  postedAtMs: z.number(),
  originalPostedAtMs: z.number().nullable().default(null),
})
export type BackupEntry = z.infer<typeof backupEntrySchema>

export type BackupDraft = DraftDoc & { readonly id: string }

/** The settings as the backup keeps them, times in ms. */
const backupSettingsSchema = settingsSchema
  .pick({ coverageMonths: true, defaultReorder: true, lastLedgerExportedIds: true })
  .extend({
    lastLedgerExportAtMs: z.number().nullable(),
    workbookImport: z
      .object({
        importedAtMs: z.number(),
        movementCount: z.number().int().min(0),
        fileName: z.string(),
      })
      .nullable(),
  })
export type BackupSettings = z.infer<typeof backupSettingsSchema>

export interface BackupRead {
  readonly items: readonly BackupItem[]
  readonly entries: readonly BackupEntry[]
  readonly drafts: readonly BackupDraft[]
  /** Empty for a backup made before items had photos. */
  readonly photos: readonly SmallPhoto[]
  /** Empty for a backup made before orders were kept. */
  readonly orders: readonly Order[]
  /** Empty for a backup made before orders were put away. */
  readonly pastOrders: readonly PastOrder[]
  /** Empty for a backup made before kits were kept. */
  readonly kits: readonly Kit[]
  /** Empty for a backup made before missing pieces were followed. */
  readonly settlements: readonly Settlement[]
  /** Which receipts had photos of their invoice. Empty for a backup made before they were kept. */
  readonly invoicePages: readonly InvoicePage[]
  /** Which permits had photos of their signed paper. Empty as above. */
  readonly signedPages: readonly SignedPage[]
  /** Empty for a backup made before comparisons with the workbook were kept. */
  readonly parityWeeks: readonly ParityWeek[]
  /** Null for a backup made before settings were kept. */
  readonly settings: BackupSettings | null
  /** Everything wrong with the file, in Arabic. A backup with any error is not restored. */
  readonly errors: readonly string[]
  /**
   * What is missing from the file or was changed in it, in Arabic. What is left can be restored,
   * once a person has read this.
   */
  readonly doubts: readonly string[]
  /** Codes that have movements while the item itself is not in the file. */
  readonly itemless: readonly string[]
  /** Null for a backup made before files said what they hold: whether it is whole is not known. */
  readonly manifest: Manifest | null
}

interface Part {
  readonly type: string
  readonly id: string
  readonly part: number
  readonly text: string
  /** See `rowMark`. Null in a backup made before rows had one. */
  readonly mark: string | null
}

function readParts(ws: XLSX.WorkSheet): Part[] {
  const out: Part[] = []
  for (let row = 2; row <= lastRow(ws); row += 1) {
    // Exactly as written: a long text is cut anywhere, also beside a space that belongs to it.
    const text = cellAt(ws, 'D', row)
    const type = (textOf(cellAt(ws, 'A', row)) ?? '').trim()
    if (type === '') continue
    out.push({
      type,
      id: (textOf(cellAt(ws, 'B', row)) ?? '').trim(),
      part: Number(cellAt(ws, 'C', row) ?? 1),
      text: text === null ? '' : String(text),
      mark: textOf(cellAt(ws, 'E', row)),
    })
  }
  return out
}

/**
 * The JSON value of each document, its parts joined in order. Null when a part is missing or there
 * twice: what is left can still read as JSON, with movements gone from the middle.
 */
function joinParts(
  parts: readonly Part[],
): Map<string, { type: string; id: string; json: string | null }> {
  const grouped = new Map<string, Part[]>()
  for (const p of parts) {
    const key = `${p.type}\u0000${p.id}`
    grouped.set(key, [...(grouped.get(key) ?? []), p])
  }
  const out = new Map<string, { type: string; id: string; json: string | null }>()
  for (const [key, list] of grouped) {
    const sorted = [...list].sort((a, b) => a.part - b.part)
    const first = sorted[0]
    if (!first) continue
    const whole = sorted.every((p, i) => p.part === i + 1)
    out.set(key, {
      type: first.type,
      id: first.id,
      json: whole ? sorted.map((p) => p.text).join('') : null,
    })
  }
  return out
}

const describe = (type: string, id: string): string =>
  type === 'settings'
    ? 'الإعدادات'
    : type === 'item'
      ? `الصنف ${id}`
      : type === 'entry'
        ? `المستند ${id}`
        : type === 'photo'
          ? `صورة الصنف ${id}`
          : type === 'order'
            ? `طلب الصنف ${id}`
            : type === 'pastOrder'
              ? `طلب قديم ${id}`
              : type === 'kit'
                ? `الطقم ${id}`
                : type === 'settlement'
                  ? `تسوية ناقص ${id}`
                  : type === 'invoicePage'
                    ? `صورة فاتورة ${id}`
                    : type === 'signedPage'
                      ? `صورة ورقة موقّعة ${id}`
                      : type === 'parityWeek'
                        ? `مقارنة أسبوع ${id}`
                        : `المسودة ${id}`

const KINDS: Readonly<Record<string, string>> = {
  item: 'الأصناف',
  entry: 'المستندات',
  draft: 'المسودات',
  photo: 'الصور',
  order: 'الطلبات',
  pastOrder: 'الطلبات القديمة',
  kit: 'الأطقم',
  settlement: 'تسويات الناقص',
  invoicePage: 'صور الفواتير',
  signedPage: 'صور الورق الموقّع',
  parityWeek: 'مقارنات الإكسيل',
  settings: 'الإعدادات',
}

function manifestOf(parts: readonly Part[]): Manifest | null {
  const row = parts.find((p) => p.type === 'format')
  try {
    return manifestSchema.safeParse(JSON.parse(row?.text ?? '')).data ?? null
  } catch {
    return null
  }
}

/** Rows that went missing, and rows whose text is not what the program wrote. */
function doubtsOf(parts: readonly Part[], manifest: Manifest | null): string[] {
  const ids = new Map<string, Set<string>>()
  for (const { type, id } of parts) ids.set(type, (ids.get(type) ?? new Set()).add(id))
  const counts = Object.entries(manifest?.counts ?? {}).flatMap(([type, expected]) => {
    const found = ids.get(type)?.size ?? 0
    if (found === expected) return []
    const kind = KINDS[type] ?? type
    return [`${kind}: المفروض ${expected}، والموجود في الملف ${found}.`]
  })
  // One marked row is enough to tell that the file was made with marks.
  const marked = manifest !== null || parts.some((p) => p.mark !== null)
  const changed = new Set(
    parts
      .filter((p) => marked && p.mark !== rowMark(p.type, p.id, p.part, p.text))
      .map((p) => (p.type === 'format' ? 'بيان محتويات الملف' : describe(p.type, p.id))),
  )
  return [...counts, ...[...changed].map((what) => `${what}: اتغيّر بعد ما النسخة اتعملت.`)]
}

/**
 * Reads the backup's data sheet. Every document is checked against the same schemas the app
 * reads with; a file with any error is reported, never half restored.
 */
export function readBackup(bytes: ArrayBuffer): BackupRead {
  const empty = {
    items: [],
    entries: [],
    drafts: [],
    photos: [],
    orders: [],
    pastOrders: [],
    kits: [],
    settlements: [],
    invoicePages: [],
    signedPages: [],
    parityWeeks: [],
    settings: null,
    doubts: [],
    itemless: [],
    manifest: null,
  }
  let book: XLSX.WorkBook
  try {
    book = XLSX.read(bytes, { type: 'array' })
  } catch {
    return { ...empty, errors: ['الملف ده مش ملف إكسل مفهوم.'] }
  }
  const ws = book.Sheets[DATA_SHEET]
  if (!ws) {
    return {
      ...empty,
      errors: [`الملف ده مش نسخة احتياطية من البرنامج (مفيش شيت "${DATA_SHEET}").`],
    }
  }
  const parts = readParts(ws)
  if (!parts.some((p) => p.type === 'format' && p.id === DATA_FORMAT)) {
    return { ...empty, errors: ['النسخة دي من إصدار قديم ومينفعش تتستعاد.'] }
  }

  const items: BackupItem[] = []
  const entries: BackupEntry[] = []
  const drafts: BackupDraft[] = []
  const photos: SmallPhoto[] = []
  const orders: Order[] = []
  const pastOrders: PastOrder[] = []
  const kits: Kit[] = []
  const settlements: Settlement[] = []
  const invoicePages: InvoicePage[] = []
  const signedPages: SignedPage[] = []
  const parityWeeks: ParityWeek[] = []
  let settings: BackupSettings | null = null
  const errors: string[] = []
  for (const { type, id, json } of joinParts(parts).values()) {
    if (type === 'format') continue
    let value: unknown
    try {
      if (json === null) throw new Error('a part is missing')
      value = JSON.parse(json)
    } catch {
      errors.push(`${describe(type, id)}: البيانات مقطوعة أو متعدّلة.`)
      continue
    }
    if (type === 'item') {
      const parsed = backupItemSchema.safeParse(value)
      if (parsed.success && parsed.data.code === id) items.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'entry') {
      const parsed = backupEntrySchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) entries.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'draft') {
      const parsed = draftSchema.safeParse(value)
      if (parsed.success) drafts.push({ ...parsed.data, id })
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'photo') {
      const parsed = smallPhotoSchema.safeParse(value)
      if (parsed.success && parsed.data.itemCode === id) photos.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'order') {
      const parsed = orderSchema.safeParse(value)
      if (parsed.success && parsed.data.itemCode === id) orders.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'pastOrder') {
      const parsed = pastOrderSchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) pastOrders.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'kit') {
      const parsed = kitSchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) kits.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'settlement') {
      const parsed = settlementSchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) settlements.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'invoicePage') {
      const parsed = invoicePageSchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) invoicePages.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'signedPage') {
      const parsed = signedPageSchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) signedPages.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'parityWeek') {
      const parsed = parityWeekSchema.safeParse(value)
      if (parsed.success && parsed.data.id === id) parityWeeks.push(parsed.data)
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else if (type === 'settings') {
      const parsed = backupSettingsSchema.safeParse(value)
      if (parsed.success) settings = parsed.data
      else errors.push(`${describe(type, id)}: البيانات مش سليمة.`)
    } else {
      errors.push(`نوع مش معروف في الملف: ${type}`)
    }
  }
  const manifest = manifestOf(parts)
  const doubts = doubtsOf(parts, manifest)
  const expected = manifest?.counts.entry ?? 0
  const lostEntries =
    new Set(parts.filter((p) => p.type === 'entry').map((p) => p.id)).size < expected
  const known = new Set(entries.map((e) => e.id))
  const orphans = entries.filter(
    (e) => e.kind === 'cancel' && (e.target === null || !known.has(e.target)),
  )
  for (const e of orphans) {
    const what = `إلغاء ${e.id}: المستند اللي بيلغيه مش موجود في النسخة`
    // Its document is among the rows the file lost: the cancel goes too, and the rest can stay.
    if (lostEntries) doubts.push(`${what}، فالإلغاء مش هيرجع.`)
    else errors.push(`${what}.`)
  }
  const codes = new Set(items.map((i) => i.code))
  const moved = new Set(entries.flatMap((e) => e.movements.map((m) => m.itemCode)))
  return {
    items,
    entries: entries.filter((e) => !orphans.includes(e)),
    drafts,
    photos,
    orders,
    pastOrders,
    kits,
    settlements,
    invoicePages,
    signedPages,
    parityWeeks,
    settings,
    errors,
    doubts,
    itemless: [...moved].filter((code) => !codes.has(code)),
    manifest,
  }
}
