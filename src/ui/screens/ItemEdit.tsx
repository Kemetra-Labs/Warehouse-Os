import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { useData } from '../../data/DataProvider'
import { saveItem, updateItem } from '../../data/repos/items'
import { settleQuickly } from '../../data/settle'
import { NOT_A_NUMBER } from '../../data/keptForms'
import { cairoToday } from '../../domain/dates'
import { lastPurchases } from '../../domain/entry'
import { formatPriceInput, parsePriceInput } from '../../domain/fieldInput'
import {
  buildItem,
  categoriesOf,
  draftFromItem,
  emptyDraft,
  itemEditPatch,
  locationsOf,
  suggestItemCode,
  suggestPage,
  validateItemDraft,
  type ItemDraft,
  type ItemField,
} from '../../domain/items'
import { formatMoney } from '../../domain/money'
import { normalizeDigits } from '../../domain/search'
import { itemSchema, type Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { ParsedField, type Parsed } from '../components/ParsedField'
import { KeptNotice } from '../components/KeptNotice'
import { useKeptForm } from '../useKeptForm'
import { ItemGtins } from './ItemGtins'
import styles from './ItemEdit.module.css'
import { usePageBar } from '../components/PageBar'

const CATEGORIES_ID = 'item-categories'
const LOCATIONS_ID = 'item-locations'
const SAVE_FAILED = 'السيرفر رفض الحفظ. راجع البيانات وجرّب تاني.'

const text = (value: string): Parsed<string> => ({ ok: true, value })
const same = (value: string): string => value

/**
 * Text that is not a number commits NaN, never "keep the old value": the draft then fails
 * validation, so a half-typed field can never be saved as the number it used to be.
 */
function parseWhole(input: string): Parsed<number | null> {
  const s = normalizeDigits(input).trim()
  if (s === '') return { ok: true, value: null }
  return { ok: true, value: /^\d+$/.test(s) ? Number(s) : Number.NaN }
}

const showWhole = (value: number | null): string =>
  value === null || Number.isNaN(value) ? '' : String(value)

function parsePrice(input: string): Parsed<number | null> {
  return { ok: true, value: parsePriceInput(input) ?? Number.NaN }
}

const showPrice = (value: number | null): string =>
  value === null || Number.isNaN(value) ? '' : formatPriceInput(value)

function Problem({ message }: { readonly message: string | undefined }): ReactNode {
  return message ? <span className={styles.problem}>{message}</span> : null
}

interface FormProps {
  readonly original: Item | null
  /** The same item as stored: its own price, not the one in use. */
  readonly stored: Item | null
  readonly items: readonly Item[]
}

/** Its server times do not go through storage whole, and nothing compares them here. */
const keptItem = itemSchema
  .omit({ updatedAt: true, priceSetAt: true })
  .transform((item): Item => ({ ...item, updatedAt: new Date(0) }))
/** Text that is not a number stays an error when the form comes back. */
const keptNumber = z.union([
  z.number(),
  z.null(),
  z.literal(NOT_A_NUMBER).transform(() => Number.NaN),
])
const formSchema = z.object({
  original: keptItem.nullable(),
  stored: keptItem.nullable(),
  typed: z.object({
    code: z.string(),
    page: keptNumber,
    category: z.string(),
    nameAr: z.string(),
    nameEn: z.string(),
    material: z.string(),
    size: z.string(),
    unit: z.string(),
    supplier: z.string(),
    gtins: z.array(z.string()).readonly(),
    authorityCode: z.string(),
    priceMinor: keptNumber,
    reorderManual: keptNumber,
    location: z.string(),
    active: z.boolean(),
  }),
  touched: z.object({ code: z.boolean(), page: z.boolean() }),
})
interface Form {
  /**
   * As the form opened on it. What another device changes meanwhile is not taken for a change made
   * here: it stays, or is asked about when both changed the same field.
   */
  readonly original: Item | null
  readonly stored: Item | null
  readonly typed: ItemDraft
  readonly touched: { readonly code: boolean; readonly page: boolean }
}

/** The add and edit form. A save writes the item document only: movements keep their prices. */
function ItemForm({ items, ...opened }: FormProps) {
  const kept = useKeptForm<Form>({
    formKey: `item-${opened.original?.code ?? 'new'}`,
    schema: formSchema,
    fresh: () => ({
      ...opened,
      typed: opened.original ? draftFromItem(opened.original) : emptyDraft(items),
      touched: { code: false, page: false },
    }),
    today: cairoToday(),
    // A receipt posted meanwhile changes the price in use, not the stored item, so nothing would ask
    // about it: a price that was typed is shown against the one of now, and any other follows it.
    reopen: (f) => {
      const now = opened.original?.priceMinor
      if (f.original === null || now === undefined || f.original.priceMinor === now) return f
      const untyped = f.typed.priceMinor === f.original.priceMinor
      return {
        ...f,
        original: { ...f.original, priceMinor: now },
        typed: untyped ? { ...f.typed, priceMinor: now } : f.typed,
      }
    },
  })
  const { original, stored, typed, touched } = kept.form
  usePageBar(original ? 'تعديل الصنف' : 'صنف جديد')
  const navigate = useNavigate()
  const { movements } = useData()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  // A new item's code and page follow the items (which may still be loading) and the category,
  // until the user types a value of their own.
  const draft: ItemDraft = original
    ? typed
    : {
        ...typed,
        code: touched.code ? typed.code : suggestItemCode(items, typed.category.trim()),
        page: touched.page ? typed.page : suggestPage(items),
      }
  const issues = validateItemDraft(draft, items, original)
  const invalid = Object.keys(issues.errors).length > 0
  const error = (field: ItemField): string | undefined => issues.errors[field]
  const patch = (change: Partial<ItemDraft>, own: Partial<Form['touched']> = {}): void =>
    kept.change((f) => ({
      ...f,
      typed: { ...f.typed, ...change },
      touched: { ...f.touched, ...own },
    }))

  const priceChanged = original !== null && draft.priceMinor !== original.priceMinor
  const target = original ? `/items/${original.code}` : '/items'

  const save = async (): Promise<void> => {
    if (invalid) return
    setSaving(true)
    setFailed(null)
    // An edit writes only what changed, so a price a receipt wrote meanwhile is kept.
    const code = original ? original.code : buildItem(draft).code
    const write = original
      ? updateItem(
          stored ?? original,
          itemEditPatch(original, draft),
          lastPurchases(movements).get(original.code)?.receiptId ?? null,
        )
      : saveItem(buildItem(draft))
    const outcome = await settleQuickly(write)
    if (outcome === 'failed') {
      setFailed(SAVE_FAILED)
      setSaving(false)
      return
    }
    kept.saved()
    void navigate(`/items/${code}`)
  }

  return (
    <section
      key={kept.epoch}
      data-column="form"
      className={styles.screen}
      aria-labelledby="edit-title"
    >
      <h1 data-page-title id="edit-title" className={styles.title}>
        {original ? 'تعديل الصنف' : 'صنف جديد'}
      </h1>
      <KeptNotice of={kept} />

      <div className={styles.grid}>
        {original ? (
          <div className={styles.locked}>
            <span>الكود</span>
            <b>
              <Bdi>{original.code}</Bdi>
            </b>
            <small>الكود مبيتغيّرش بعد ما الصنف يتعمل.</small>
          </div>
        ) : (
          <ParsedField<string>
            label="الكود"
            value={draft.code}
            format={same}
            parse={text}
            dir="ltr"
            hint={<Problem message={error('code')} />}
            onCommit={(code) => patch({ code }, { code: true })}
          />
        )}
        <ParsedField<number | null>
          label="رقم الصفحة"
          replaces
          value={draft.page}
          format={showWhole}
          parse={parseWhole}
          inputMode="numeric"
          dir="ltr"
          hint={<Problem message={error('page')} />}
          onCommit={(page) => patch({ page }, { page: true })}
        />
      </div>

      <ParsedField<string>
        label="الاسم بالعربي"
        value={draft.nameAr}
        format={same}
        parse={text}
        hint={<Problem message={error('nameAr')} />}
        onCommit={(nameAr) => patch({ nameAr })}
      />
      <ParsedField<string>
        label="الاسم بالإنجليزي (اختياري)"
        value={draft.nameEn}
        format={same}
        parse={text}
        dir="ltr"
        onCommit={(nameEn) => patch({ nameEn })}
      />
      <ParsedField<string>
        label="الفئة"
        value={draft.category}
        format={same}
        parse={text}
        list={CATEGORIES_ID}
        hint={<Problem message={error('category')} />}
        onCommit={(category) => patch({ category })}
      />
      <datalist id={CATEGORIES_ID}>
        {categoriesOf(items).map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <div className={styles.grid}>
        <ParsedField<string>
          label="الخامة"
          value={draft.material}
          format={same}
          parse={text}
          onCommit={(material) => patch({ material })}
        />
        <ParsedField<string>
          label="المقاس"
          value={draft.size}
          format={same}
          parse={text}
          onCommit={(size) => patch({ size })}
        />
        <ParsedField<string>
          label="الوحدة"
          value={draft.unit}
          format={same}
          parse={text}
          onCommit={(unit) => patch({ unit })}
        />
        <ParsedField<string>
          label="الشركة الموردة"
          value={draft.supplier}
          format={same}
          parse={text}
          onCommit={(supplier) => patch({ supplier })}
        />
      </div>

      <div className={styles.grid}>
        <ParsedField<number | null>
          label="السعر (جنيه)"
          replaces
          value={draft.priceMinor}
          format={showPrice}
          parse={parsePrice}
          inputMode="decimal"
          dir="ltr"
          changed={priceChanged}
          hint={
            priceChanged && original ? (
              <>
                السعر القديم <Bdi>{formatMoney(original.priceMinor)}</Bdi>. الحركات القديمة هتفضل
                بسعرها.
              </>
            ) : (
              <Problem message={error('priceMinor')} />
            )
          }
          onCommit={(priceMinor) => patch({ priceMinor })}
        />
        <ParsedField<number | null>
          label="حد الطلب اليدوي (اختياري)"
          replaces
          value={draft.reorderManual}
          format={showWhole}
          parse={parseWhole}
          inputMode="numeric"
          dir="ltr"
          hint={<Problem message={error('reorderManual')} />}
          onCommit={(reorderManual) => patch({ reorderManual })}
        />
      </div>

      <ParsedField<string>
        label="المكان: رقم الرف أو الدولاب (اختياري)"
        value={draft.location}
        format={same}
        parse={text}
        list={LOCATIONS_ID}
        hint={<Problem message={error('location')} />}
        onCommit={(location) => patch({ location })}
      />
      <datalist id={LOCATIONS_ID}>
        {locationsOf(items).map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>

      <ParsedField<string>
        label="كود الهيئة (اختياري)"
        value={draft.authorityCode}
        format={same}
        parse={text}
        inputMode="numeric"
        dir="ltr"
        hint={<Problem message={error('authorityCode')} />}
        onCommit={(authorityCode) => patch({ authorityCode })}
      />

      <ItemGtins gtins={draft.gtins} onChange={(gtins) => patch({ gtins })} />
      {error('gtins') ? (
        <p className={styles.alert} role="alert">
          {error('gtins')}
        </p>
      ) : null}
      {issues.warnings.map((w) => (
        <p key={w} className={styles.warning} role="status">
          {w}
        </p>
      ))}

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={draft.active}
          onChange={(e) => patch({ active: e.target.checked })}
        />
        <span>الصنف شغال (لو موقوف مش بيظهر في القوايم)</span>
      </label>

      {failed ? (
        <p className={styles.alert} role="alert">
          {failed}
        </p>
      ) : null}

      <div className={styles.actions}>
        <Button
          variant="primary"
          size="main"
          disabled={invalid || saving}
          onClick={() => void save()}
        >
          {saving ? 'بيحفظ...' : 'حفظ'}
        </Button>
        <Link to={target} className={styles.cancel} onClick={() => kept.saved()}>
          إلغاء
        </Link>
      </div>
    </section>
  )
}

/** `/items/new` and `/items/:code/edit`. */
export function ItemEdit() {
  const { code } = useParams()
  const { items, stored } = useData()
  const original = items.find((i) => i.code === code) ?? null
  const kept = stored.items.find((i) => i.code === code) ?? null
  if (code !== undefined && original === null) {
    return (
      <section data-column="form" className={styles.screen}>
        <h1 className={styles.title}>الصنف ده مش موجود</h1>
        <Link to="/items">ارجع لقائمة الأصناف</Link>
      </section>
    )
  }
  return <ItemForm key={code ?? 'new'} original={original} stored={kept} items={items} />
}
