import { useEffect, useState, type ReactNode } from 'react'
import { readInvoiceFile, type PageFile } from '../../data/repos/invoicePages'
import { saveDataUrl } from '../screens/saveDownload'
import { Button } from './Button'
import styles from './InvoicePageView.module.css'

/** Reads the picture of a page. A stable function. */
export type ReadPage = (fileId: string) => Promise<PageFile>

/** The picture of a page: undefined while it is read. */
export function usePageFile(fileId: string, read: ReadPage): PageFile | undefined {
  const [done, setDone] = useState<{ readonly id: string; readonly file: PageFile } | null>(null)
  const got = done?.id === fileId ? done.file : undefined
  const offline = got === 'offline'
  useEffect(() => {
    let current = true
    const load = (): void =>
      void read(fileId).then((file) => {
        if (current) setDone({ id: fileId, file })
      })
    if (!offline) load()
    // It could not be read: ask again when the network is back.
    else window.addEventListener('online', load)
    return () => {
      current = false
      window.removeEventListener('online', load)
    }
  }, [fileId, offline, read])
  return got
}

const noteOf = (file: 'offline' | 'gone' | undefined): string =>
  file === 'offline'
    ? 'الصورة مش على الجهاز ده. هتظهر لما النت يرجع.'
    : file === 'gone'
      ? 'الصورة دي اتمسحت.'
      : 'جاري فتح الصورة...'

export interface InvoicePageViewProps {
  readonly fileId: string
  /** "ورقة 1". */
  readonly label: string
  /** The name of the downloaded picture, without its ending. */
  readonly fileName: string
  /** What the picture is of: the invoice, unless said. */
  readonly of?: string
  /** Where the picture is read from: the invoices, unless said. */
  readonly read?: ReadPage
  /** Shown after the zoom and download buttons. */
  readonly children?: ReactNode
}

/** One photographed page, large enough to read, to zoom and to download. */
export function InvoicePageView({
  fileId,
  label,
  fileName,
  of = 'الفاتورة',
  read = readInvoiceFile,
  children,
}: InvoicePageViewProps) {
  const file = usePageFile(fileId, read)
  const url = typeof file === 'object' ? file.url : null
  const [zoomed, setZoomed] = useState(false)
  return (
    <div className={styles.view}>
      {url ? (
        <div
          className={styles.frame}
          data-zoomed={zoomed || undefined}
          // Reached with Tab, so the arrows can move a zoomed page.
          tabIndex={0}
          role="group"
          aria-label={label}
        >
          <img src={url} alt={`صورة ${of}، ${label}`} data-testid="invoice-page" />
        </div>
      ) : (
        <p className={styles.note} role="status">
          {noteOf(typeof file === 'object' ? undefined : file)}
        </p>
      )}
      <div className={styles.tools}>
        {url ? (
          <>
            <Button aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
              {zoomed ? 'صغّر' : 'كبّر'}
            </Button>
            <Button onClick={() => saveDataUrl(url, `${fileName}.jpg`)}>نزّل الصورة</Button>
          </>
        ) : null}
        {children}
      </div>
    </div>
  )
}
