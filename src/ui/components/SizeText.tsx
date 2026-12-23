import { Bdi } from './Bdi'
import styles from './Bdi.module.css'

const ARABIC = /[\u0600-\u06FF]/
/** A measure inside the text: from its first Latin letter or digit (and its sign) to its last. */
const MEASURE = /([Øø⌀+±]?[0-9A-Za-z](?:[^\u0600-\u06FF()]*[0-9A-Za-z"'%°])?)/

/** As `Bdi`: longer text than this may have to break. */
const SHORT = 12

/**
 * An item's size. Most are measures (`4.5 × 12`) and read left to right. One with an Arabic word
 * (`9 ثقوب`) reads right to left like the words around it, with each measure kept whole.
 */
export function SizeText({ size }: { readonly size: string }) {
  if (!ARABIC.test(size)) return <Bdi>{size}</Bdi>
  return (
    <bdi dir="rtl" className={size.length <= SHORT ? styles.whole : undefined}>
      {/* A capturing split: the measures are the odd parts. */}
      {size.split(MEASURE).map((part, i) =>
        i % 2 === 1 ? (
          <bdi key={i} dir="ltr">
            {part}
          </bdi>
        ) : (
          part
        ),
      )}
    </bdi>
  )
}
