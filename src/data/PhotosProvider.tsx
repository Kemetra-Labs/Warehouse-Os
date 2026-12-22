import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { SmallPhoto } from '../domain/photos'
import { subscribePhotos } from './repos/photos'
import { syncStore } from './sync'

export interface PhotosValue {
  /** The small photo of each item that has one, by item code. */
  readonly photos: ReadonlyMap<string, SmallPhoto>
  /** False until the photos are known: an item then does not count as having none. */
  readonly loaded: boolean
  /** The server itself has answered: these are all the photos there are. */
  readonly confirmed: boolean
  /** The rules refuse photos: they were deployed before photos existed. */
  readonly denied: boolean
}

const NONE: PhotosValue = { photos: new Map(), loaded: false, confirmed: false, denied: false }

const PhotosContext = createContext<PhotosValue>(NONE)

/** Outside the provider there are no photos, so a component that shows one works anywhere. */
export const usePhotos = (): PhotosValue => useContext(PhotosContext)

/**
 * The photos have their own listener, apart from the store's data: nothing waits for them, and when
 * they cannot be read (rules deployed before photos existed) every screen still works without them.
 */
export function PhotosProvider({ children }: { readonly children: ReactNode }) {
  const [value, setValue] = useState<PhotosValue>(NONE)
  const [stopped, setStopped] = useState(false)
  useEffect(() => {
    if (stopped) return
    const off = subscribePhotos({
      onData: (rows, meta) => {
        syncStore.reportPending('photos', meta.pendingCount)
        setValue((prev) => ({
          photos: new Map(rows.map((p) => [p.itemCode, p])),
          // An empty cache is not an answer: the server has not been heard yet.
          loaded: prev.loaded || rows.length > 0 || !meta.fromCache,
          confirmed: prev.confirmed || !meta.fromCache,
          denied: false,
        }))
      },
      onError: (error) => {
        syncStore.reportPending('photos', 0)
        const denied = error.kind === 'denied'
        setValue((prev) => (denied ? { ...NONE, denied } : { ...prev, confirmed: false }))
        setStopped(true)
      },
    })
    return () => {
      off()
      syncStore.reportPending('photos', 0)
    }
  }, [stopped])
  useEffect(() => {
    // A listener that was refused never speaks again: listen anew when the person comes back, so the
    // photos appear once the rules are deployed.
    if (!stopped) return
    const again = (): void => {
      if (document.visibilityState === 'visible') setStopped(false)
    }
    const events = ['focus', 'online'] as const
    for (const e of events) window.addEventListener(e, again)
    document.addEventListener('visibilitychange', again)
    return () => {
      for (const e of events) window.removeEventListener(e, again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [stopped])
  return <PhotosContext.Provider value={value}>{children}</PhotosContext.Provider>
}
