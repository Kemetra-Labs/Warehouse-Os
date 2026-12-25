import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { pagesByReceipt, type InvoicePage } from '../domain/invoicePages'
import { subscribeInvoicePages } from './repos/invoicePages'
import { useSideCollection } from './useSideCollection'

export interface InvoicePagesValue {
  readonly pages: readonly InvoicePage[]
  readonly byReceipt: ReadonlyMap<string, readonly InvoicePage[]>
  /** False until they are known: a receipt then does not count as having no photo. */
  readonly loaded: boolean
  /** The server itself has answered: these are all there are. */
  readonly confirmed: boolean
  /** The rules refuse them: they were deployed before invoice photos existed. */
  readonly denied: boolean
}

const NONE: InvoicePagesValue = {
  pages: [],
  byReceipt: new Map(),
  loaded: false,
  confirmed: false,
  denied: false,
}

const InvoicePagesContext = createContext<InvoicePagesValue>(NONE)

/** Outside the provider no receipt has a photo. */
export const useInvoicePages = (): InvoicePagesValue => useContext(InvoicePagesContext)

export function InvoicePagesProvider({ children }: { readonly children: ReactNode }) {
  const { rows, loaded, confirmed, denied } = useSideCollection(
    'invoicePages',
    subscribeInvoicePages,
  )
  const value = useMemo<InvoicePagesValue>(
    () => ({ pages: rows, byReceipt: pagesByReceipt(rows), loaded, confirmed, denied }),
    [rows, loaded, confirmed, denied],
  )
  return <InvoicePagesContext.Provider value={value}>{children}</InvoicePagesContext.Provider>
}
