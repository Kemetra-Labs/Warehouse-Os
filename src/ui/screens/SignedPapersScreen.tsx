import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useSignedPages } from '../../data/SignedPagesProvider'
import { useVouchers } from '../../data/useVouchers'
import { formatDay } from '../../domain/fieldInput'
import { toSignedPaper, type SignedPage, type Voucher } from '../../domain/signedPapers'
import { parseVoucherCode, readVoucherCode } from '../../domain/voucherCode'
import { Scanner } from '../../scan/Scanner'
import type { ScanCode, ScanFeedback, ScanSource } from '../../scan/types'
import { Bdi } from '../components/Bdi'
import { Button } from '../components/Button'
import { usePageBar } from '../components/PageBar'
import { useWide } from './movements/useWide'
import styles from './SignedPapersScreen.module.css'

const TITLE = 'الورق الموقّع'
const TO_MORE = { to: '/more', label: 'المزيد' }
const NOT_A_PAPER = 'الباركود ده مش بتاع إذن مطبوع من البرنامج.'
const NOT_HERE = 'الإذن ده مش موجود على الجهاز ده. لو اتعمل على جهاز تاني، استنى النت وجرّب تاني.'
const PAGE = 40

export interface SignedPapersViewProps {
  readonly all: readonly Voucher[]
  readonly unsigned: readonly Voucher[]
  readonly known: boolean
  readonly denied: boolean
  readonly signed: ReadonlyMap<string, readonly SignedPage[]>
  readonly scanSource?: ScanSource
}

/** Finds the document of a paper by its barcode, and lists the permits with no signed copy. */
export function SignedPapersView(props: SignedPapersViewProps) {
  const { all, unsigned, known, denied, signed, scanSource } = props
  usePageBar(TITLE, TO_MORE)
  const navigate = useNavigate()
  const wide = useWide()
  // On a phone the camera is what the screen was opened for.
  const [camera, setCamera] = useState<'off' | 'on' | 'none'>(wide ? 'off' : 'on')
  const [text, setText] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  /** Two documents that share one code: which of them is for the person to say. */
  const [choices, setChoices] = useState<readonly Voucher[]>([])
  const [count, setCount] = useState(PAGE)

  const open = (code: string | null): ScanFeedback => {
    const found = code === null ? [] : all.filter((v) => v.code === code)
    const [only, ...rest] = found
    setChoices(rest.length > 0 ? found : [])
    if (!only) {
      setNotice(code === null ? NOT_A_PAPER : NOT_HERE)
      return 'unknown'
    }
    setNotice(null)
    // One with no copy yet was scanned to be photographed; any other, to be looked at.
    if (rest.length === 0) void navigate(signed.has(only.docId) ? only.link : toSignedPaper(only))
    return 'known'
  }
  const onSubmit = (e: FormEvent): void => {
    e.preventDefault()
    if (text.trim() !== '') open(parseVoucherCode(text))
  }
  const list = (rows: readonly Voucher[], label: string) => (
    <ul className={styles.rows} aria-label={label}>
      {rows.map((v) => (
        <li key={v.docId}>
          <Link to={toSignedPaper(v)} className={styles.row}>
            <span className={styles.text}>
              <b>{v.title}</b>
              <small>{v.party}</small>
            </span>
            <small>
              <Bdi>{formatDay(v.businessDate)}</Bdi>
            </small>
          </Link>
        </li>
      ))}
    </ul>
  )

  return (
    <section data-column="form" className={styles.screen} aria-labelledby="signed-title">
      <nav data-page-back aria-label="تنقل">
        <Link to="/more">المزيد</Link>
      </nav>
      <h1 data-page-title id="signed-title" className={styles.title}>
        {TITLE}
      </h1>
      <p className={styles.note}>اقرا الباركود اللي فوق الورقة، والإذن بتاعها هيفتح لوحده.</p>
      {camera === 'on' ? (
        <div className={styles.camera}>
          <Scanner
            fill
            source={scanSource}
            onCode={(code: ScanCode) => open(readVoucherCode(code.rawValue))}
            onUnavailable={() => setCamera('none')}
            hint="وجّه الكاميرا على باركود الورقة"
          />
        </div>
      ) : null}
      {camera === 'none' ? (
        <p className={styles.note} role="status">
          الكاميرا مش شغالة. اكتب الكود اللي تحت الباركود.
        </p>
      ) : (
        <Button onClick={() => setCamera(camera === 'on' ? 'off' : 'on')}>
          {camera === 'on' ? 'اقفل الكاميرا' : 'اقرا بالكاميرا'}
        </Button>
      )}
      <form className={styles.form} onSubmit={onSubmit}>
        <label className={styles.field}>
          <span>أو اكتب الكود اللي تحت الباركود</span>
          <input
            type="text"
            dir="ltr"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="W-XXXXXXXX"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <Button type="submit">افتح الإذن</Button>
      </form>
      {notice ? (
        <p className={styles.error} role="alert">
          {notice}
        </p>
      ) : null}
      {choices.length > 0 ? (
        <>
          <p className={styles.note} role="status">
            الكود ده على أكتر من إذن. اختار بتاع الورقة دي.
          </p>
          {list(choices, 'الأذون بنفس الكود')}
        </>
      ) : null}

      <h2 className={styles.heading}>
        أذون من غير ورقة موقّعة{unsigned.length > 0 ? ` (${unsigned.length})` : ''}
      </h2>
      {denied ? (
        <p className={styles.note}>
          تصوير الورق الموقّع هيشتغل بعد ما نسخة البرنامج الجديدة تتنشر على السيرفر.
        </p>
      ) : !known ? (
        <p className={styles.note}>لسه ما عرفناش مين اتصوّر. محتاج نت.</p>
      ) : unsigned.length === 0 ? (
        <p className={styles.note}>كل الأذون الجديدة ليها ورقة موقّعة.</p>
      ) : (
        <>
          {list(unsigned.slice(0, count), 'أذون من غير ورقة موقّعة')}
          {unsigned.length > count ? (
            <Button onClick={() => setCount(count + PAGE)}>
              شوف أكتر ({unsigned.length - count})
            </Button>
          ) : null}
        </>
      )}
    </section>
  )
}

/** The route `/signed`. */
export default function SignedPapersScreen() {
  const { byDocument, denied } = useSignedPages()
  const { all, unsigned, known } = useVouchers()
  return (
    <SignedPapersView
      all={all}
      unsigned={unsigned}
      known={known}
      denied={denied}
      signed={byDocument}
    />
  )
}
