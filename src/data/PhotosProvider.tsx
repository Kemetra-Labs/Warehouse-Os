import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { SmallPhoto } from '../domain/photos'
import { subscribePhotos } from './repos/photos'
import { syncStore } from './sync'

export interface PhotosValue {
  /** The small photo of each item that has one, by item code. */
  readonly photos: ReadonlyMap<string, SmallPhoto>
  /** False until the photos are known: an item then does not count as having none. */
  readonly loaded: boolean
}

const NONE: PhotosValue = { photos: new Map(), loaded: false }

const PhotosContext = createContext<PhotosValue>(NONE)

/** Outside the provider there are no photos, so a component that shows one works anywhere. */
export const usePhotos = (): PhotosValue => useContext(PhotosContext)

/**
 * The photos have their own listener, apart from the store's data: nothing waits for them, and when
 * they cannot be read (rules deployed before photos existed) every screen still works without them.
 */
export function PhotosProvider({ children }: { readonly children: ReactNode }) {
  const [value, setValue] = useState<PhotosValue>(NONE)
  useEffect(() => {
    const off = subscribePhotos({
      onData: (rows, meta) => {
        syncStore.reportPending('photos', meta.pendingCount)
        setValue((prev) => ({
          photos: new Map(rows.map((p) => [p.itemCode, p])),
          // An empty cache is not an answer: the server has not been heard yet.
          loaded: prev.loaded || rows.length > 0 || !meta.fromCache,
        }))
      },
      onError: () => {
        syncStore.reportPending('photos', 0)
        setValue(NONE)
      },
    })
    return () => {
      off()
      syncStore.reportPending('photos', 0)
    }
  }, [])
  return <PhotosContext.Provider value={value}>{children}</PhotosContext.Provider>
}
