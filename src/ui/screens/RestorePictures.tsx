import type { ChangeEvent } from 'react'
import type { PicturesPlan } from '../../data/restorePictures'
import shared from './ImportParity.module.css'
import styles from './Exports.module.css'

/** React's types lack it: the person picks a folder, and the page gets the files in it. */
const FOLDER = { webkitdirectory: '' }

export interface PicturesKind {
  /** 'صور الفواتير', and one of them: 'صورة فاتورة'. */
  readonly name: string
  readonly one: string
  /** How many the backup knows of. */
  readonly count: number
  /** Null when the rules do not take them yet. */
  readonly plan: PicturesPlan | null
}

export interface RestorePicturesProps {
  /** The kinds of photos that the backup knows of. */
  readonly kinds: readonly PicturesKind[]
  /** A folder was chosen. */
  readonly chosen: boolean
  readonly onFiles: (files: readonly File[]) => void
}

/** The photos of papers are files beside the workbook, so they need the folder itself. */
export function RestorePictures({ kinds, chosen, onFiles }: RestorePicturesProps) {
  const onChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (files.length > 0) onFiles(files)
  }
  const missing = kinds.some(({ plan }) => plan !== null && plan.missing > 0)
  return (
    <div className={styles.list} data-testid="restore-pictures">
      {kinds.map(({ name, one, count, plan }) =>
        plan === null ? (
          <p key={name} className={styles.warning} role="alert">
            في النسخة {count} {one} مش هترجع دلوقتي، لأن قواعد السيرفر قديمة. انشر نسخة البرنامج
            الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
          </p>
        ) : (
          <p key={name} className={styles.note}>
            {name} في النسخة: {count} (موجود قبل كده: {plan.already}).
            {plan.pages.length > 0 ? ` هترجع ${plan.pages.length}.` : ''}
            {plan.missing > 0 && chosen
              ? ` ${plan.missing} صورة مش موجودة في الفولدر، ومش هترجع.`
              : ''}
          </p>
        ),
      )}
      {missing && !chosen ? (
        <p className={styles.note}>
          الصور ملفات لوحدها جنب ملف الإكسيل: اختار فولدر النسخ عشان ترجع.
        </p>
      ) : null}
      {missing || chosen ? (
        <label className={shared.pick}>
          اختار فولدر النسخ
          <input
            className={shared.file}
            type="file"
            aria-label="فولدر النسخ"
            onChange={onChange}
            {...FOLDER}
          />
        </label>
      ) : null}
    </div>
  )
}
