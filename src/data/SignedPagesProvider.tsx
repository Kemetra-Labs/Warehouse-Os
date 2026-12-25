import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { signedByDocument, type SignedPage } from '../domain/signedPapers'
import { subscribeSignedPages } from './repos/signedPages'
import { useSideCollection } from './useSideCollection'

export interface SignedPagesValue {
  readonly pages: readonly SignedPage[]
  readonly byDocument: ReadonlyMap<string, readonly SignedPage[]>
  /** False until they are known: a document then does not count as having no signed copy. */
  readonly loaded: boolean
  /** The server itself has answered: these are all there are. */
  readonly confirmed: boolean
  /** The rules refuse them: they were deployed before signed papers existed. */
  readonly denied: boolean
}

const NONE: SignedPagesValue = {
  pages: [],
  byDocument: new Map(),
  loaded: false,
  confirmed: false,
  denied: false,
}

const SignedPagesContext = createContext<SignedPagesValue>(NONE)

/** Outside the provider no document has a signed copy. */
export const useSignedPages = (): SignedPagesValue => useContext(SignedPagesContext)

export function SignedPagesProvider({ children }: { readonly children: ReactNode }) {
  const { rows, loaded, confirmed, denied } = useSideCollection('signedPages', subscribeSignedPages)
  const value = useMemo<SignedPagesValue>(
    () => ({ pages: rows, byDocument: signedByDocument(rows), loaded, confirmed, denied }),
    [rows, loaded, confirmed, denied],
  )
  return <SignedPagesContext.Provider value={value}>{children}</SignedPagesContext.Provider>
}
