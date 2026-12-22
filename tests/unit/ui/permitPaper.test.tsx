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
import { issueDoc, item, mov, receiptDoc } from '../../helpers/exportFixtures'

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

  it('a draft has no paper', () => {
    render(<ReceiptPaper receipt={receiptDoc({ status: 'draft' })} items={items} />)
    expect(host.textContent).toBe('')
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
