import { useState, type FormEvent } from 'react'
import { countOf } from '../../domain/arabicCount'
import { kitFrom, kitNamed, MAX_KIT_LINES, MAX_KIT_NAME, type Kit } from '../../domain/kits'
import type { IssueDraft } from '../../domain/issue'
import { itemLabel, ltr } from '../../domain/itemLabel'
import type { Item } from '../../domain/types'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import styles from './KitsSheet.module.css'

export interface KitsControl {
  readonly kits: readonly Kit[]
  /** False until the first answer: an empty list is not yet "no kits". */
  readonly loaded: boolean
  /** The server's rules are older than kits: none can be kept yet. */
  readonly denied: boolean
  readonly onSave: (kit: Kit) => void
  readonly onDelete: (id: string) => void
}

interface FormProps {
  readonly control: KitsControl
  readonly draft: IssueDraft
  readonly items: readonly Item[]
  readonly onAdd: (kit: Kit) => void
}

function KitsForm({ control, draft, items, onAdd }: FormProps) {
  const [name, setName] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const byCode = new Map(items.map((i) => [i.code, i]))
  const contents = (kit: Kit): string =>
    kit.lines
      .map((l) => {
        const item = byCode.get(l.itemCode)
        return `${item ? itemLabel(item) : ltr(l.itemCode)} × ${l.qty}`
      })
      .join('، ')
  const tooMany = draft.requested.length > MAX_KIT_LINES

  const save = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    const old = kitNamed(name, control.kits)
    const kit = kitFrom(draft, name, control.kits, () => crypto.randomUUID())
    if (!kit) return
    control.onSave(kit)
    setSaved(old ? `اتبدّل طقم «${old.name}» بأصناف الدفعة دي.` : `اتحفظ «${kit.name}».`)
    setName('')
  }

  if (control.denied) {
    return (
      <p className={styles.note}>الأطقم محتاجة نشر النسخة الجديدة من البرنامج على السيرفر الأول.</p>
    )
  }
  if (!control.loaded) return <p className={styles.note}>بنجيب الأطقم...</p>
  return (
    <div className={styles.box}>
      {control.kits.length === 0 ? (
        <p className={styles.note}>
          لسه مفيش أطقم. ضيف الأصناف اللي بتخرج مع بعض على الدفعة، واحفظها هنا باسم.
        </p>
      ) : (
        <ul className={styles.list} aria-label="الأطقم">
          {control.kits.map((kit) => (
            <li key={kit.id}>
              <button type="button" className={styles.kit} onClick={() => onAdd(kit)}>
                <b>{kit.name}</b>
                <small>{contents(kit)}</small>
              </button>
              <Button
                variant={deleting === kit.id ? 'danger' : 'secondary'}
                aria-label={`${deleting === kit.id ? 'أكّد مسح' : 'امسح'} «${kit.name}»`}
                onClick={() => {
                  if (deleting !== kit.id) return setDeleting(kit.id)
                  control.onDelete(kit.id)
                  setDeleting(null)
                }}
              >
                {deleting === kit.id ? 'أكّد المسح' : 'امسح'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {draft.requested.length > 0 ? (
        <form className={styles.save} onSubmit={save}>
          <label className={styles.field}>
            <span>احفظ أصناف الدفعة دي ({countOf(draft.requested.length, 'item')}) كطقم</span>
            <input
              type="text"
              dir="auto"
              autoComplete="off"
              maxLength={MAX_KIT_NAME}
              placeholder="اسم الطقم"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={name.trim() === '' || tooMany}>
            احفظ الطقم
          </Button>
          {tooMany ? (
            <p className={styles.note}>الطقم آخره {MAX_KIT_LINES} صنف.</p>
          ) : (
            <p className={styles.note}>لو الاسم موجود، الطقم القديم بيتبدّل.</p>
          )}
          {saved ? (
            <p className={styles.note} role="status">
              {saved}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  )
}

/** The button on a batch's items, and the sheet behind it. */
export function KitsButton(props: FormProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>أطقم جاهزة</Button>
      <BottomSheet open={open} title="أطقم جاهزة" onClose={() => setOpen(false)}>
        {open ? (
          <KitsForm
            {...props}
            onAdd={(kit) => {
              setOpen(false)
              props.onAdd(kit)
            }}
          />
        ) : null}
      </BottomSheet>
    </>
  )
}
