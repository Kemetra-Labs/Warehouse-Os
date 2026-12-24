/**
 * The lines of the ledger that belong to no document of this app, as a search lists them: a return
 * or a settlement written by hand, and the old papers that came with the workbook. Each opens the
 * item movements, narrowed to it.
 */
import { toMillis } from './dates'
import { notesOf, type StoreDocument } from './documents'
import type { MovementRow } from './entry'
import { itemLabel } from './itemLabel'
import type { SourceKind } from './movementsView'
import { MOVEMENT_TYPES, type Item } from './types'

/** The movements of one day and source, and of one item when there is only one. */
function movementsLink(source: SourceKind, day: string, codes: readonly string[]): string {
  const params = new URLSearchParams({ from: day, to: day })
  const [code] = codes
  if (codes.length === 1 && code !== undefined) params.set('item', code)
  params.set('source', source)
  return `/movements?${params.toString()}`
}

/** What one row of the workbook has in common with the others of its paper. */
const paperOf = (m: MovementRow): string =>
  // With no number there is no paper to join its rows: each stands alone.
  m.docNumber === null
    ? m.id
    : [m.type, m.docNumber, m.businessDate, m.supplier ?? '', m.reference ?? ''].join('\u0000')

export function ledgerRecords(
  movements: readonly MovementRow[],
  items: readonly Pick<Item, 'code' | 'nameAr' | 'size'>[],
): StoreDocument[] {
  const byCode = new Map(items.map((i) => [i.code, i]))
  const reversal = new Map<string, MovementRow>()
  const papers = new Map<string, MovementRow[]>()
  for (const m of movements) {
    if (m.reverses !== null) {
      reversal.set(m.reverses, m)
      continue
    }
    const own = m.source.kind === 'manual' && m.source.id === null
    if (!own && m.source.kind !== 'import') continue
    const key = own ? m.id : paperOf(m)
    const rows = papers.get(key)
    if (rows) rows.push(m)
    else papers.set(key, [m])
  }
  return [...papers.values()]
    .flatMap((rows): StoreDocument[] => {
      const [first] = rows
      if (first === undefined) return []
      const codes = [...new Set(rows.map((m) => m.itemCode))]
      const item = byCode.get(first.itemCode)
      const name = item ? itemLabel(item) : first.itemCode
      const byHand = first.source.kind === 'manual'
      const cancelled = rows.every((m) => reversal.has(m.id))
      const word = byHand && first.type === MOVEMENT_TYPES.RETURN ? 'مرتجع يدوي' : first.type
      return [
        {
          key: `m-${first.id}`,
          kind: byHand ? 'adjust' : 'import',
          status: cancelled ? 'cancelled' : 'posted',
          title: byHand ? word : `${word} · من ملف الإكسيل`,
          ref: word,
          party: first.supplier?.trim() ?? '',
          ...(codes.length === 1 ? { item: name } : {}),
          numbers: first.docNumber === null ? [] : [first.docNumber],
          notes: notesOf(
            rows.flatMap((m) => [
              ['السبب', m.reason] as const,
              ['ملاحظة', m.note] as const,
              ['المرجع', m.reference] as const,
              ['سبب الإلغاء', reversal.get(m.id)?.reason] as const,
            ]),
          ),
          items: codes.length,
          businessDate: first.businessDate,
          cancelled,
          link: movementsLink(byHand ? 'manual' : 'import', first.businessDate, codes),
          postedMs: toMillis(first.postedAt) || Number.MAX_SAFE_INTEGER,
        },
      ]
    })
    .sort((a, b) => b.businessDate.localeCompare(a.businessDate) || b.postedMs - a.postedMs)
}
