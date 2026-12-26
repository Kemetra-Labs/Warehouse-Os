import { unmarked } from '../../domain/itemLabel'
import { useEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router'
import { addSignedPage, deleteSignedPage, readSignedFile } from '../../data/repos/signedPages'
import { useSignedPages } from '../../data/SignedPagesProvider'
import { signedAnchor, signedPageName } from '../../domain/signedPapers'
import { PagePhotos } from './PagePhotos'

const NOT_YET = 'تصوير الورق الموقّع هيشتغل بعد ما نسخة البرنامج الجديدة تتنشر على السيرفر.'

export interface SignedPapersProps {
  readonly docId: string
  /** The document as its photos are named: "إذن صرف دفعة 12". */
  readonly name: string
  /** A cancelled document keeps the paper that was signed, and takes no more. */
  readonly cancelled: boolean
}

/** الورقة الموقّعة: the photographed pages of a posted permit, after it was printed and signed. */
export function SignedPapers({ docId, name, cancelled }: SignedPapersProps) {
  const { byDocument, loaded, denied } = useSignedPages()
  const { hash } = useLocation()
  const box = useRef<HTMLDivElement>(null)
  const anchor = signedAnchor(docId)
  const pointed = hash === `#${anchor}`
  // The way here was to this paper: the page opens on it, not on the top of a long document.
  useEffect(() => {
    if (pointed) box.current?.scrollIntoView?.({ block: 'center' })
  }, [pointed])
  const signed = byDocument.get(docId)
  // Its picture has the page's own id.
  const pages = useMemo(() => (signed ?? []).map((p) => ({ id: p.id, fileId: p.id })), [signed])
  return (
    <div ref={box} id={anchor}>
      <PagePhotos
        title="الورقة الموقّعة"
        of="الورقة الموقّعة"
        name={name}
        fileName={(n) => signedPageName(unmarked(name), n)}
        listLabel="الورق الموقّع"
        takeLabel="صوّر الورقة الموقّعة"
        pages={pages}
        hint="اطبع الإذن، وبعد التوقيع صوّره عشان يتحفظ معاه."
        loaded={loaded}
        denied={denied}
        notYet={NOT_YET}
        locked={cancelled}
        read={readSignedFile}
        onAdd={(image, at) => addSignedPage(docId, image, at)}
        onDelete={(page) => deleteSignedPage(page.id)}
      />
    </div>
  )
}
