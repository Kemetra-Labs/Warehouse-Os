import { useId, useState } from 'react'
import { settleQuickly } from '../../data/settle'
import { PhotoError, shrinkPage } from '../../data/shrinkPhoto'
import { useWide } from '../screens/movements/useWide'
import { BottomSheet } from './BottomSheet'
import { Button } from './Button'
import { InvoicePageView, usePageFile, type ReadPage } from './InvoicePageView'
import styles from './PagePhotos.module.css'
import { PhotoPick, PhotoPicks } from './PhotoPick'

const SAVE_FAILED = 'السيرفر رفض حفظ الصورة. جرّب تاني.'
const DELETE_FAILED = 'ما قدرناش نمسح الصورة. جرّب تاني.'
const FAILED = 'حصلت مشكلة في الصورة. جرّب تاني.'

function Thumb({ fileId, read, label, onOpen }: ThumbProps) {
  const file = usePageFile(fileId, read)
  return (
    <button type="button" className={styles.page} aria-haspopup="dialog" onClick={onOpen}>
      <span className={styles.thumb}>
        {typeof file === 'object' ? (
          <img src={file.url} alt="" />
        ) : file === 'offline' ? (
          'محتاجة نت'
        ) : file === 'gone' ? (
          'اتمسحت'
        ) : (
          '...'
        )}
      </span>
      {label}
    </button>
  )
}

interface ThumbProps {
  readonly fileId: string
  readonly read: ReadPage
  readonly label: string
  readonly onOpen: () => void
}

/** One photographed page: `fileId` names its picture. */
export interface PhotoPage {
  readonly id: string
  readonly fileId: string
}

export interface PagePhotosProps<P extends PhotoPage> {
  readonly title: string
  /** What is photographed, as it is said inside a sentence: "الفاتورة". */
  readonly of: string
  /** The title of a page that is opened: "فاتورة 77". */
  readonly name: string
  /** The name of a downloaded page, without its ending. */
  readonly fileName: (n: number) => string
  readonly listLabel: string
  /** On the camera's button while there is no page yet. */
  readonly takeLabel: string
  readonly pages: readonly P[]
  /** Said once it is known that there is no page. */
  readonly hint: string
  /** The hint asks harder. */
  readonly pressing?: boolean
  /** False until the pages are known. */
  readonly loaded: boolean
  /** The rules refuse them: `notYet` says so. */
  readonly denied: boolean
  readonly notYet: string
  /** The pages there are stay, and no more are taken. */
  readonly locked: boolean
  /** A stable function. */
  readonly read: ReadPage
  readonly onAdd: (image: string, at: number) => Promise<void>
  readonly onDelete: (page: P) => Promise<void>
}

/**
 * The photographed pages of one paper: taken with the camera or chosen from the device, opened large,
 * and deleted after a question.
 */
export function PagePhotos<P extends PhotoPage>(props: PagePhotosProps<P>) {
  const { of, pages, loaded, denied, locked, read } = props
  const heading = useId()
  const wide = useWide()
  const [openId, setOpenId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  /** The question was asked: its buttons take each other's place, and the focus goes with them. */
  const [asked, setAsked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const at = pages.findIndex((p) => p.id === openId)
  const open = pages[at]

  if (locked && pages.length === 0) return null

  /** Each page opens without the delete question, also after a page that went while it was asked. */
  const show = (id: string | null): void => {
    setOpenId(id)
    setConfirming(false)
    setAsked(false)
  }
  const close = (): void => show(null)

  const run = async (work: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const problem = await work()
      // Not cleared here: a refusal of an earlier page may have been told meanwhile.
      if (problem !== null) setError(problem)
    } catch {
      setError(FAILED)
    } finally {
      setBusy(false)
    }
  }

  const add = (files: readonly File[]): void => {
    const taken = Date.now()
    void run(async () => {
      let problem: string | null = null
      for (const [i, file] of files.entries()) {
        try {
          const write = props.onAdd(await shrinkPage(file), taken + i)
          // A photo takes longer to send than the wait below: a refusal after it is still told.
          write.catch(() => setError(SAVE_FAILED))
          if ((await settleQuickly(write)) === 'failed') problem = SAVE_FAILED
        } catch (err) {
          // One bad file does not keep the pages after it from being saved.
          problem = err instanceof PhotoError ? err.message : FAILED
        }
      }
      return problem
    })
  }

  const remove = (page: P): void => {
    close()
    void run(async () =>
      (await settleQuickly(props.onDelete(page))) === 'failed' ? DELETE_FAILED : null,
    )
  }

  const missing = loaded && !denied && pages.length === 0
  return (
    <section className={styles.box} aria-labelledby={heading}>
      <h2 id={heading} className={styles.title}>
        {props.title}
      </h2>
      {missing ? <p className={props.pressing ? styles.hint : styles.note}>{props.hint}</p> : null}
      {pages.length > 0 ? (
        <ul className={styles.pages} aria-label={props.listLabel}>
          {pages.map((p, i) => (
            <li key={p.id}>
              <Thumb
                fileId={p.fileId}
                read={read}
                label={`ورقة ${i + 1}`}
                onOpen={() => show(p.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {locked ? null : (
        <PhotoPicks>
          {wide ? null : (
            <PhotoPick
              label={pages.length > 0 ? 'صوّر ورقة كمان' : props.takeLabel}
              camera
              disabled={busy || denied}
              onPick={add}
            />
          )}
          <PhotoPick
            label={wide ? 'اختار صورة من الجهاز' : 'اختار من الصور'}
            multiple
            disabled={busy || denied}
            onPick={add}
          />
        </PhotoPicks>
      )}
      {denied ? <p className={styles.note}>{props.notYet}</p> : null}
      {busy ? (
        <p className={styles.note} role="status">
          لحظة واحدة...
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <BottomSheet
        open={open !== undefined}
        title={`${props.name}${open ? ` · ورقة ${at + 1} من ${pages.length}` : ''}`}
        onClose={close}
      >
        {open ? (
          <InvoicePageView
            key={open.id}
            fileId={open.fileId}
            label={`ورقة ${at + 1}`}
            fileName={props.fileName(at + 1)}
            of={of}
            read={read}
          >
            {locked ? null : confirming ? (
              <>
                <p className={styles.ask} role="status">
                  الصورة هتتمسح من كل الأجهزة. متأكد؟
                </p>
                <Button variant="danger" onClick={() => remove(open)}>
                  أيوه، امسحها
                </Button>
                <Button autoFocus onClick={() => setConfirming(false)}>
                  لأ
                </Button>
              </>
            ) : (
              <Button
                variant="danger"
                autoFocus={asked}
                disabled={busy}
                onClick={() => {
                  setAsked(true)
                  setConfirming(true)
                }}
              >
                امسح الصورة
              </Button>
            )}
          </InvoicePageView>
        ) : null}
      </BottomSheet>
    </section>
  )
}
