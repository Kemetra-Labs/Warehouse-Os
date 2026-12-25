import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { signedByDocument, type SignedPage } from '../domain/signedPapers'
import { subscribeSignedPages } from './repos/signedPages'
import { useSideCollection } from './useSideCollection'

export interface SignedPagesValue {
  readonly byDocument: ReadonlyMap<string, readonly SignedPage[]>
  /** False until they are known: a document then does not count as having no signed copy. */
  readonly loaded: boolean
  /** The rules refuse them: they were deployed before signed papers existed. */
  readonly denied: boolean
}

const NONE: SignedPagesValue = {
  byDocument: new Map(),
  loaded: false,
  denied: false,
}

const SignedPagesContext = createContext<SignedPagesValue>(NONE)

/** Outside the provider no document has a signed copy. */
export const useSignedPages = (): SignedPagesValue => useContext(SignedPagesContext)

export function SignedPagesProvider({ children }: { readonly children: ReactNode }) {
  const { rows, loaded, denied } = useSideCollection('signedPages', subscribeSignedPages)
  const value = useMemo<SignedPagesValue>(
    () => ({ byDocument: signedByDocument(rows), loaded, denied }),
    [rows, loaded, denied],
  )
  return <SignedPagesContext.Provider value={value}>{children}</SignedPagesContext.Provider>
}
