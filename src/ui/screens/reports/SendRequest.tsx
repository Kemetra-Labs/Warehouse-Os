import { useState } from 'react'
import { MAX_LINK, whatsappLink } from '../../../domain/orderMessage'
import { markMessage } from '../../../training/mode'
import { Button } from '../../components/Button'
import styles from './OrderSheets.module.css'

/** A request to a company, on its way out: WhatsApp, or copied to paste anywhere. */
export function SendRequest(props: {
  /** Nothing is left to correct in it. */
  readonly ready: boolean
  readonly message: () => string
}) {
  const { ready } = props
  const message = (): string => markMessage(props.message())
  const [copied, setCopied] = useState<string | null>(null)
  const tooLong = ready && whatsappLink(message()).length > MAX_LINK
  const copy = (): void => {
    const text = message()
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => setCopied(text))
      .catch(() => setCopied(''))
  }
  return (
    <>
      {tooLong ? (
        <p className={styles.note}>الطلب طويل على لينك واتساب. انسخ الرسالة والزقها في المحادثة.</p>
      ) : null}
      <Button
        disabled={!ready || tooLong}
        onClick={() => window.open(whatsappLink(message()), '_blank', 'noopener')}
      >
        ابعت الطلب على واتساب
      </Button>
      <Button disabled={!ready} onClick={copy}>
        انسخ الرسالة
      </Button>
      {copied === null || (copied !== '' && (!ready || copied !== message())) ? null : (
        <p className={styles.note} role="status">
          {copied === '' ? 'ما قدرناش ننسخ. استخدم زرار واتساب.' : 'الرسالة اتنسخت.'}
        </p>
      )}
    </>
  )
}
