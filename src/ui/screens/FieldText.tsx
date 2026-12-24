import type { FieldValue } from '../../domain/itemEdits'
import type { DiffField } from '../../domain/itemDiffs'
import { formatMoney } from '../../domain/money'
import { Bdi } from '../components/Bdi'

export interface FieldTextProps {
  readonly field: DiffField
  readonly value: FieldValue
}

/** The value of an item's field, as a person reads it. */
export function FieldText({ field, value }: FieldTextProps) {
  if (field === 'active') return value ? 'شغال' : 'موقوف'
  if (value === null || value === '') return 'فاضي'
  if (field === 'priceMinor') return <Bdi>{formatMoney(Number(value))}</Bdi>
  return <Bdi>{String(value)}</Bdi>
}
