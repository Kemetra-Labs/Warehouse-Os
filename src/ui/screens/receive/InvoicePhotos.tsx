import { useState } from 'react'
import { useInvoicePages } from '../../../data/InvoicePagesProvider'
import { addInvoicePage, deleteInvoicePage } from '../../../data/repos/invoicePages'
import { settleQuickly } from '../../../data/settle'
import { PhotoError, shrinkPage } from '../../../data/shrinkPhoto'
import { pageName, type InvoicePage } from '../../../domain/invoicePages'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import { InvoicePageView, useInvoiceFile } from '../../components/InvoicePageView'
import { PhotoPick, PhotoPicks } from '../../components/PhotoPick'
import { useWide } from '../movements/useWide'
import styles from './InvoicePhotos.module.css'

const SAVE_FAILED = 'السيرفر رفض حفظ الصورة. جرّب تاني.'
const DELETE_FAILED = 'ما قدرناش نمسح الصورة. جرّب تاني.'
const FAILED = 'حصلت مشكلة في الصورة. جرّب تاني.'
const NOT_YET = 'صور الفواتير هتشتغل بعد ما نسخة البرنامج الجديدة تتنشر على السيرفر.'
const NONE: readonly InvoicePage[] = []

function Thumb({ page, label, onOpen }: ThumbProps) {
  const file = useInvoiceFile(page.fileId)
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
  readonly page: InvoicePage
  readonly label: string
  readonly onOpen: () => void
}

export interface InvoicePhotosProps {
  readonly receiptId: string
  readonly invoiceNo: string
  /** The count differs from the invoice: the photo is what settles it with the company. */
  readonly differs: boolean
  /** A cancelled receipt shows the photos it has and keeps them: its corrected copy shares them. */
  readonly cancelled: boolean
}

/**
 * The photographed pages of the company's invoice, on the receipt's review and on the posted
 * receipt. Never needed for posting, and can be added after it.
 */
export function InvoicePhotos({ receiptId, invoiceNo, differs, cancelled }: InvoicePhotosProps) {
  const { byReceipt, loaded, denied } = useInvoicePages()
  const wide = useWide()
  const [openId, setOpenId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  /** The question was asked: its buttons take each other's place, and the focus goes with them. */
  const [asked, setAsked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pages = byReceipt.get(receiptId) ?? NONE
  const at = pages.findIndex((p) => p.id === openId)
  const open = pages[at]

  if (cancelled && pages.length === 0) return null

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
          const write = addInvoicePage(receiptId, await shrinkPage(file), taken + i)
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

  const remove = (page: InvoicePage): void => {
    close()
    void run(async () =>
      (await settleQuickly(deleteInvoicePage(page))) === 'failed' ? DELETE_FAILED : null,
    )
  }

  const no = invoiceNo.trim()
  const missing = loaded && !denied && pages.length === 0
  return (
    <section className={styles.box} aria-labelledby="invoice-photos">
      <h2 id="invoice-photos" className={styles.title}>
        صورة فاتورة الشركة
      </h2>
      {missing ? (
        <p className={differs ? styles.hint : styles.note}>
          {differs
            ? 'العدّ مختلف عن الفاتورة. صوّرها عشان تبقى معاك لو حصل خلاف مع الشركة.'
            : 'صوّر الفاتورة عشان تلاقيها هنا لو احتجتها بعدين.'}
        </p>
      ) : null}
      {pages.length > 0 ? (
        <ul className={styles.pages} aria-label="ورق الفاتورة">
          {pages.map((p, i) => (
            <li key={p.id}>
              <Thumb page={p} label={`ورقة ${i + 1}`} onOpen={() => show(p.id)} />
            </li>
          ))}
        </ul>
      ) : null}
      {cancelled ? null : (
        <PhotoPicks>
          {wide ? null : (
            <PhotoPick
              label={pages.length > 0 ? 'صوّر ورقة كمان' : 'صوّر الفاتورة'}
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
      {denied ? <p className={styles.note}>{NOT_YET}</p> : null}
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
        title={`${no === '' ? 'الفاتورة' : `فاتورة ${no}`}${open ? ` · ورقة ${at + 1} من ${pages.length}` : ''}`}
        onClose={close}
      >
        {open ? (
          <InvoicePageView
            key={open.id}
            fileId={open.fileId}
            label={`ورقة ${at + 1}`}
            fileName={pageName(no, at + 1)}
          >
            {cancelled ? null : confirming ? (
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
