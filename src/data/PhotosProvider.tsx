import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { SmallPhoto } from '../domain/photos'
import { subscribePhotos } from './repos/photos'
import { useSideCollection } from './useSideCollection'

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

export function PhotosProvider({ children }: { readonly children: ReactNode }) {
  const side = useSideCollection('photos', subscribePhotos)
  const value = useMemo<PhotosValue>(() => {
    const { rows, ...state } = side
    return { photos: new Map(rows.map((p) => [p.itemCode, p])), ...state }
  }, [side])
  return <PhotosContext.Provider value={value}>{children}</PhotosContext.Provider>
}
