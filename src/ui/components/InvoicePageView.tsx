import { useEffect, useState, type ReactNode } from 'react'
import { readInvoiceFile } from '../../data/repos/invoicePages'
import { saveDataUrl } from '../screens/saveDownload'
import { Button } from './Button'
import styles from './InvoicePageView.module.css'

/** The picture of a page: undefined while it is read, null when it cannot be had now. */
export function useInvoiceFile(fileId: string): string | null | undefined {
  const [read, setRead] = useState<{ readonly id: string; readonly url: string | null } | null>(
    null,
  )
  const got = read?.id === fileId ? read.url : undefined
  const missing = got === null
  useEffect(() => {
    let current = true
    const load = (): void =>
      void readInvoiceFile(fileId).then((url) => {
        if (current) setRead({ id: fileId, url })
      })
    if (!missing) load()
    // It could not be read: ask again when the network is back.
    else window.addEventListener('online', load)
    return () => {
      current = false
      window.removeEventListener('online', load)
    }
  }, [fileId, missing])
  return got
}

export const NOT_HERE = 'الصورة مش على الجهاز ده. هتظهر لما النت يرجع.'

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
  const url = useInvoiceFile(fileId)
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
          {url === null ? NOT_HERE : 'جاري فتح الصورة...'}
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
