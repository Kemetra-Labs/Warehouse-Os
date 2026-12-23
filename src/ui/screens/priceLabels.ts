import { formatMoney } from '../../domain/money'

export const percentLabel = (percent: number | null): string =>
  percent === null ? '' : `${Math.abs(percent)}%`

/** In words, not by colour or sign alone: "زاد 12.50 (10%)". */
export function changeLabel(before: number, now: number, percent: number | null): string {
  const word = now > before ? 'زاد' : 'نزل'
  const share = percentLabel(percent)
  return `${word} ${formatMoney(Math.abs(now - before))}${share === '' ? '' : ` (${share})`}`
}
