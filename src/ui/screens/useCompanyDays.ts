import { useMemo } from 'react'
import { useData } from '../../data/DataProvider'
import { useOrders } from '../../data/OrdersProvider'
import { usePastOrders } from '../../data/PastOrdersProvider'
import { monthsBefore } from '../../domain/prices'
import { deliveriesOf, usualDaysByCompany } from '../../domain/supplierDelivery'
import { useCairoToday } from '../useCairoToday'

/** The span the company report opens with too. */
export const USUAL_MONTHS = 12

/** How many days each company usually takes, from the orders of the last year. */
export function useCompanyDays(): ReadonlyMap<string, number> {
  const { movements } = useData()
  const { orders } = useOrders()
  const { past } = usePastOrders()
  const from = monthsBefore(useCairoToday(), USUAL_MONTHS)
  return useMemo(
    () => usualDaysByCompany(deliveriesOf({ items: [], orders, past, movements, from }).arrived),
    [orders, past, movements, from],
  )
}
