import type { ChangeEvent } from 'react'
import type { PicturesPlan } from '../../data/restorePictures'
import shared from './ImportParity.module.css'
import styles from './Exports.module.css'

/** React's types lack it: the person picks a folder, and the page gets the files in it. */
const FOLDER = { webkitdirectory: '' }

export interface RestorePicturesProps {
  /** How many photos of invoices the backup knows of. */
  readonly count: number
  /** Null when the rules do not take them yet. */
  readonly plan: PicturesPlan | null
  /** A folder was chosen. */
  readonly chosen: boolean
  readonly onFiles: (files: readonly File[]) => void
}

/** The photos of invoices are files beside the workbook, so they need the folder itself. */
export function RestorePictures({ count, plan, chosen, onFiles }: RestorePicturesProps) {
  const onChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (files.length > 0) onFiles(files)
  }
  if (plan === null) {
    return (
      <p className={styles.warning} role="alert" data-testid="restore-pictures">
        في النسخة {count} صورة فاتورة مش هترجع دلوقتي، لأن قواعد السيرفر قديمة. انشر نسخة البرنامج
        الجديدة واعمل الاستعادة تاني، ومفيش حاجة هتتكرر.
      </p>
    )
  }
  return (
    <div className={styles.list} data-testid="restore-pictures">
      <p className={styles.note}>
        صور الفواتير في النسخة: {count} (موجود قبل كده: {plan.already}).
        {plan.pages.length > 0 ? ` هترجع ${plan.pages.length}.` : ''}
        {plan.missing > 0
          ? chosen
            ? ` ${plan.missing} صورة مش موجودة في الفولدر، ومش هترجع.`
            : ' الصور ملفات لوحدها جنب ملف الإكسيل: اختار فولدر النسخ عشان ترجع.'
          : ''}
      </p>
      {plan.missing > 0 || chosen ? (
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
