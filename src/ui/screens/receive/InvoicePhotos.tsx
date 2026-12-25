import { useInvoicePages } from '../../../data/InvoicePagesProvider'
import {
  addInvoicePage,
  deleteInvoicePage,
  readInvoiceFile,
} from '../../../data/repos/invoicePages'
import { pageName, type InvoicePage } from '../../../domain/invoicePages'
import { PagePhotos } from '../../components/PagePhotos'
import { docNo } from '../../../domain/itemLabel'

const NOT_YET = 'صور الفواتير هتشتغل بعد ما نسخة البرنامج الجديدة تتنشر على السيرفر.'
const NONE: readonly InvoicePage[] = []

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
  const no = invoiceNo.trim()
  return (
    <PagePhotos
      title="صورة فاتورة الشركة"
      of="الفاتورة"
      name={no === '' ? 'الفاتورة' : `فاتورة ${docNo(no)}`}
      fileName={(n) => pageName(no, n)}
      listLabel="ورق الفاتورة"
      takeLabel="صوّر الفاتورة"
      pages={byReceipt.get(receiptId) ?? NONE}
      hint={
        differs
          ? 'العدّ مختلف عن الفاتورة. صوّرها عشان تبقى معاك لو حصل خلاف مع الشركة.'
          : 'صوّر الفاتورة عشان تلاقيها هنا لو احتجتها بعدين.'
      }
      pressing={differs}
      loaded={loaded}
      denied={denied}
      notYet={NOT_YET}
      locked={cancelled}
      read={readInvoiceFile}
      onAdd={(image, at) => addInvoicePage(receiptId, image, at)}
      onDelete={deleteInvoicePage}
    />
  )
}
