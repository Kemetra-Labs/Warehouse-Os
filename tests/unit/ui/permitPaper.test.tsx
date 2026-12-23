import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  IssuePaper,
  issuePaperReady,
  PaperButton,
  ReceiptPaper,
} from '../../../src/ui/screens/PermitPaper'
import { buttonByText, click } from '../../helpers/dom'
import { issueDoc, issueMovements, item, mov, receiptDoc } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const render = (el: ReactElement): void => act(() => root.render(el))

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const items = [item('SCR-01'), item('SCR-02')]

describe('the printed permit', () => {
  it('an issue waits for its movements, then shows the prices they were posted at', () => {
    const batch = issueDoc()
    expect(issuePaperReady({ batch, movements: [] })).toBe(false)
    render(<IssuePaper batch={batch} items={items} movements={[]} />)
    expect(host.textContent).toBe('')

    const movements = batch.issued.map((l) =>
      mov({ id: `${batch.id}-L${l.n}`, itemCode: l.itemCode, priceMinor: 123_45 }),
    )
    expect(issuePaperReady({ batch, movements })).toBe(true)
    render(<IssuePaper batch={batch} items={items} movements={movements} />)
    expect(host.textContent).toContain(`إذن صرف — دفعة ${batch.number}`)
    expect(host.textContent).toContain('123.45')
    expect(host.textContent).toContain('أمين المخزن')
    expect(host.querySelectorAll('tbody:first-of-type tr')).toHaveLength(batch.issued.length)
  })

  it('a cancelled receipt says so in its title', () => {
    render(<ReceiptPaper receipt={receiptDoc({ status: 'cancelled' })} items={items} />)
    expect(host.textContent).toContain('ملغي — إذن استلام')
  })

  it('an issue prints its own lines, the item each substitute stands for, and the stored totals', () => {
    const batch = issueDoc()
    render(<IssuePaper batch={batch} items={items} movements={issueMovements(batch)} />)
    const rows = [...host.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    )
    expect(rows.slice(0, 3).map((r) => [r[2], r[4], r[5], r[6]])).toEqual([
      ['SCR-01', '3', '125.50', '376.50'],
      ['SCR-02', '3', '50.00', '150.00'],
      ['SCR-02', '1', '50.00', '50.00'],
    ])
    expect(rows[2]?.[7]).toContain(items[0]?.nameAr)
    expect(rows.slice(3)).toEqual([
      ['عدد القطع', '7', ''],
      ['قيمة المطلوب', '652.00'],
      ['قيمة المصروف', '576.50'],
      ['الفرق', '-75.50'],
    ])
  })

  it('a cancelled issue says so in its title', () => {
    const batch = issueDoc({ status: 'cancelled' })
    render(<IssuePaper batch={batch} items={items} movements={issueMovements(batch)} />)
    expect(host.textContent).toContain('ملغي — إذن صرف')
  })

  it('a draft has no paper', () => {
    render(<ReceiptPaper receipt={receiptDoc({ status: 'draft' })} items={items} />)
    expect(host.textContent).toBe('')
  })

  it('dates the paper by the day it is printed, not the day the screen was opened', () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') })
    render(<ReceiptPaper receipt={receiptDoc()} items={items} />)
    expect(host.textContent).toContain('طُبع بتاريخ 23/12/2026')

    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'))
    act(() => void window.dispatchEvent(new Event('beforeprint')))
    // The copy kept with the signatures is the one that reaches the paper.
    expect(host.querySelector('[data-closing]')?.textContent).toContain('طُبع بتاريخ 24/12/2026')
    act(() => void window.dispatchEvent(new Event('afterprint')))
    vi.useRealTimers()
  })

  it('keeps a form feed in a name from ending the page header early', () => {
    const batch = issueDoc({ rep: 'أحمد\f} body { display: none' })
    render(<IssuePaper batch={batch} items={items} movements={issueMovements(batch)} />)
    const css = host.querySelector('style')?.textContent ?? ''
    expect(css).toContain('أحمد')
    expect(css).not.toContain('\f')
  })
})

describe('PaperButton', () => {
  it('asks to wait instead of printing the screen while the document is loading', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    render(<PaperButton ready={false} />)
    click(buttonByText(host, 'اطبع الإذن'))
    expect(print).not.toHaveBeenCalled()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    render(<PaperButton ready />)
    expect(host.querySelector('[role="alert"]')).toBeNull()
    click(buttonByText(host, 'اطبع الإذن'))
    expect(print).toHaveBeenCalledOnce()
  })
})
