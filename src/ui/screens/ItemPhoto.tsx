import { useEffect, useState, type ChangeEvent } from 'react'
import { usePhotos } from '../../data/PhotosProvider'
import { deletePhoto, readLargePhoto, savePhoto } from '../../data/repos/photos'
import type { SmallPhoto } from '../../domain/photos'
import { settleQuickly } from '../../data/settle'
import { PhotoError, shrinkPhoto } from '../../data/shrinkPhoto'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { useWide } from './movements/useWide'
import styles from './ItemPhoto.module.css'

const SAVE_FAILED = 'السيرفر رفض حفظ الصورة. جرّب تاني.'
const NOT_YET = 'الصور هتشتغل بعد ما نسخة البرنامج الجديدة تتنشر على السيرفر.'
const DELETE_FAILED = 'ما قدرناش نمسح الصورة. جرّب تاني.'
const FAILED = 'حصلت مشكلة في الصورة. جرّب تاني.'

/** The large photo, once it is read; the small one stands in until then, and offline. */
function useLarge(photo: SmallPhoto | undefined): string | undefined {
  const [large, setLarge] = useState<{ readonly version: string; readonly url: string } | null>(
    null,
  )
  const code = photo?.itemCode
  const version = photo?.version
  useEffect(() => {
    if (code === undefined || version === undefined) return
    let current = true
    void readLargePhoto(code, version).then((url) => {
      if (current && url !== null) setLarge({ version, url })
    })
    return () => {
      current = false
    }
  }, [code, version])
  return large !== null && large.version === version ? large.url : photo?.small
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

/**
 * The item's photo beside its name: tap it to take or choose one, see it large, change it or
 * remove it. What it has to say (saving, refused) takes a line of its own under the name.
 */
export function ItemPhoto({ code, name }: ItemPhotoProps) {
  const { photos, denied } = usePhotos()
  const wide = useWide()
  const shown = useLarge(photos.get(code))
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
    }
  }

  const save = (file: File): void => {
    // The file is in hand: the sheet goes, and the card says it is being saved.
    close()
    void run(async () => {
      const photo = await shrinkPhoto(file)
      const write = savePhoto(code, photo)
      // A photo takes longer to send than the wait below: a refusal after it is still told.
      write.catch(() => setError(SAVE_FAILED))
      return (await settleQuickly(write)) === 'failed' ? SAVE_FAILED : null
    })
  }

  const remove = (): void => {
    close()
    void run(async () =>
      (await settleQuickly(deletePhoto(code))) === 'failed' ? DELETE_FAILED : null,
    )
  }

  const picks = (
    <div className={styles.picks}>
      {/* A laptop has no camera to point at a shelf. */}
      {wide ? null : <Pick label="صوّر بالكاميرا" camera disabled={busy || denied} onPick={save} />}
      <Pick
        label={wide ? 'اختار صورة من الجهاز' : 'اختار من الصور'}
        disabled={busy || denied}
        onPick={save}
      />
    </div>
  )

  return (
    <>
      <section className={styles.box} aria-label="صورة الصنف">
        {shown === undefined ? (
          <button
            type="button"
            className={styles.add}
            aria-haspopup="dialog"
            disabled={denied}
            // Not "disabled" while saving: the sheet hands the focus back to this tile.
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) setOpen(true)
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
            </svg>
            ضيف صورة
          </button>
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
        <BottomSheet open={open} title={name} onClose={close}>
          <div className={styles.sheet}>
            {shown === undefined ? (
              picks
            ) : (
              <>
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
              </>
            )}
          </div>
        </BottomSheet>
      </section>
      {denied ? <p className={styles.note}>{NOT_YET}</p> : null}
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
    </>
  )
}
