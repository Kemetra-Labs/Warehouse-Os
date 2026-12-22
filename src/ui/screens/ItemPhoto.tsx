import { useEffect, useState, type ChangeEvent } from 'react'
import { usePhotos } from '../../data/PhotosProvider'
import { deletePhoto, readLargePhoto, savePhoto } from '../../data/repos/photos'
import { settleQuickly } from '../../data/settle'
import { PhotoError, shrinkPhoto } from '../../data/shrinkPhoto'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { useWide } from './movements/useWide'
import styles from './ItemPhoto.module.css'

const SAVE_FAILED = 'السيرفر رفض حفظ الصورة. لازم نسخة البرنامج الجديدة تتنشر الأول.'
const DELETE_FAILED = 'ما قدرناش نمسح الصورة. جرّب تاني.'
const FAILED = 'حصلت مشكلة في الصورة. جرّب تاني.'

/** The large photo, once it is read; the small one stands in until then, and offline. */
function useLarge(code: string, small: string | undefined): string | undefined {
  const [large, setLarge] = useState<{ readonly of: string; readonly url: string } | null>(null)
  useEffect(() => {
    if (small === undefined) return
    let current = true
    void readLargePhoto(code).then((url) => {
      if (current && url !== null) setLarge({ of: small, url })
    })
    return () => {
      current = false
    }
  }, [code, small])
  return large !== null && large.of === small ? large.url : small
}

interface PickProps {
  readonly label: string
  readonly camera?: boolean
  readonly disabled: boolean
  readonly onPick: (file: File) => void
}

function Pick({ label, camera = false, disabled, onPick }: PickProps) {
  const onChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    // Cleared, so the same file can be picked again after a failure.
    e.target.value = ''
    if (file) onPick(file)
  }
  return (
    <label className={styles.pick} data-disabled={disabled || undefined}>
      {label}
      <input
        type="file"
        accept="image/*"
        capture={camera ? 'environment' : undefined}
        disabled={disabled}
        onChange={onChange}
      />
    </label>
  )
}

export interface ItemPhotoProps {
  readonly code: string
  readonly name: string
}

/** The item's photo on its card: take or choose one, see it large, change it or remove it. */
export function ItemPhoto({ code, name }: ItemPhotoProps) {
  const { photos } = usePhotos()
  const wide = useWide()
  const small = photos.get(code)?.small
  const shown = useLarge(code, small)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = (): void => {
    setOpen(false)
    setConfirming(false)
  }

  const run = async (work: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setError(await work())
    } catch (err) {
      setError(err instanceof PhotoError ? err.message : FAILED)
    } finally {
      setBusy(false)
      close()
    }
  }

  const save = (file: File): void =>
    void run(async () => {
      const photo = await shrinkPhoto(file)
      return (await settleQuickly(savePhoto(code, photo))) === 'failed' ? SAVE_FAILED : null
    })

  const remove = (): void =>
    void run(async () =>
      (await settleQuickly(deletePhoto(code))) === 'failed' ? DELETE_FAILED : null,
    )

  const picks = (
    <div className={styles.picks}>
      {/* A laptop has no camera to point at a shelf. */}
      {wide ? null : <Pick label="صوّر بالكاميرا" camera disabled={busy} onPick={save} />}
      <Pick
        label={wide ? 'اختار صورة من الجهاز' : 'اختار من الصور'}
        disabled={busy}
        onPick={save}
      />
    </div>
  )

  return (
    <section className={styles.box} aria-label="صورة الصنف">
      {shown === undefined ? (
        picks
      ) : (
        <button
          type="button"
          className={styles.photo}
          aria-label="كبّر الصورة أو غيّرها"
          onClick={() => setOpen(true)}
        >
          <img src={shown} alt={`صورة ${name}`} data-testid="item-photo" />
        </button>
      )}
      {busy ? (
        <p className={styles.note} role="status">
          بيحفظ الصورة...
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <BottomSheet open={open && shown !== undefined} title={name} onClose={close}>
        <div className={styles.sheet}>
          <img className={styles.large} src={shown} alt={`صورة ${name}`} />
          {confirming ? (
            <div className={styles.confirm}>
              <p>الصورة هتتمسح من كل الأجهزة. متأكد؟</p>
              <Button variant="danger" disabled={busy} onClick={remove}>
                أيوه، امسحها
              </Button>
              <Button disabled={busy} onClick={() => setConfirming(false)}>
                لأ
              </Button>
            </div>
          ) : (
            <>
              {picks}
              <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>
                امسح الصورة
              </Button>
            </>
          )}
        </div>
      </BottomSheet>
    </section>
  )
}
