import { useMemo } from 'react'
import { loans } from '../domain/loan'
import { unsignedVouchers, vouchers, type Voucher } from '../domain/signedPapers'
import { supplierReturns } from '../domain/supplierReturn'
import { useData } from './DataProvider'
import { useSignedPages } from './SignedPagesProvider'

export interface VouchersValue {
  readonly all: readonly Voucher[]
  /** With no signed copy, the oldest first. None until it is known which have one. */
  readonly unsigned: readonly Voucher[]
  /** Which have a signed copy is known, or the rules are older than signed papers. */
  readonly known: boolean
}

const NONE: readonly Voucher[] = []

/** Every posted permit, and those whose signed paper was not photographed yet. */
export function useVouchers(): VouchersValue {
  const { receipts, issueBatches, movements } = useData()
  const { byDocument, loaded, denied } = useSignedPages()
  const all = useMemo(
    () => vouchers(receipts, issueBatches, supplierReturns(movements), loans(movements)),
    [receipts, issueBatches, movements],
  )
  const unsigned = useMemo(
    () => (loaded ? unsignedVouchers(all, byDocument) : NONE),
    [all, byDocument, loaded],
  )
  return { all, unsigned, known: loaded || denied }
}
