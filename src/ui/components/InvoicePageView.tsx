import { useEffect, useState, type ReactNode } from 'react'
import { readInvoiceFile, type InvoiceFile } from '../../data/repos/invoicePages'
import { saveDataUrl } from '../screens/saveDownload'
import { Button } from './Button'
import styles from './InvoicePageView.module.css'

/** The picture of a page: undefined while it is read. */
export function useInvoiceFile(fileId: string): InvoiceFile | undefined {
  const [read, setRead] = useState<{ readonly id: string; readonly file: InvoiceFile } | null>(null)
  const got = read?.id === fileId ? read.file : undefined
  const offline = got === 'offline'
  useEffect(() => {
    let current = true
    const load = (): void =>
      void readInvoiceFile(fileId).then((file) => {
        if (current) setRead({ id: fileId, file })
      })
    if (!offline) load()
    // It could not be read: ask again when the network is back.
    else window.addEventListener('online', load)
    return () => {
      current = false
      window.removeEventListener('online', load)
    }
  }, [fileId, offline])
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
  /** Shown after the zoom and download buttons. */
  readonly children?: ReactNode
}

/** One page of the invoice, large enough to read, to zoom and to download. */
export function InvoicePageView({ fileId, label, fileName, children }: InvoicePageViewProps) {
  const file = useInvoiceFile(fileId)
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
          <img src={url} alt={`صورة الفاتورة، ${label}`} data-testid="invoice-page" />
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
