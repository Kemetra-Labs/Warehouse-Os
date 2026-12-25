import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loans } from '../../../src/domain/loan'
import type { PaybackInput } from '../../../src/domain/loan'
import { LoanDetail, NewLoanView } from '../../../src/ui/screens/Loans'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { item, mov } from '../../helpers/exportFixtures'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/app/AuthProvider', () => ({ useAuth: () => ({ state: {} }) }))
vi.mock('../../../src/data/DataProvider', () => ({ useData: () => ({}) }))

const items = [item('SCR-01', { nameAr: 'مسمار' })]
const stock = [mov({ itemCode: 'SCR-01', qty: 3 })]
const row = mov({
  id: 'ln-a-L1',
  type: 'تسوية',
  qty: -2,
  docNumber: '1',
  supplier: 'مستشفى النور',
  reason: 'سلفة',
  source: { kind: 'manual', id: 'ln-a' },
})

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.querySelectorAll('[role="dialog"]').forEach((d) => d.remove())
})

async function mount(view: React.ReactNode): Promise<void> {
  await act(async () => root.render(<MemoryRouter>{view}</MemoryRouter>))
  await flush()
}

describe('a new loan', () => {
  it('asks for the hospital and saves what the store can give', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true })
    const onSaved = vi.fn()
    await mount(
      <NewLoanView
        side="lent"
        items={items}
        hospitals={[]}
        movements={stock}
        number={4}
        today="2026-12-23"
        onSave={onSave}
        onSaved={onSaved}
      />,
    )
    click(buttonByText(host, 'ضيف صنف'))
    await flush()
    type(document.querySelector('[aria-label="ابحث عن الصنف"]'), 'SCR')
    click(
      [...document.querySelectorAll('li button')].find((b) => b.textContent?.includes('SCR-01'))!,
    )
    type(host.querySelector('[aria-label="كمية SCR-01"]'), '4')
    const save = () => buttonByText(host, 'سجّل السلفة') as HTMLButtonElement
    expect(host.textContent).toContain('الرصيد 3 بس')
    expect(host.textContent).toContain('اكتب اسم المستشفى')
    type(host.querySelector('input[list="loan-hospitals"]'), 'مستشفى النور')
    type(host.querySelector('[aria-label="كمية SCR-01"]'), '2')
    click(save())
    await flush()
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      number: 4,
      hospital: 'مستشفى النور',
      lines: [{ itemCode: 'SCR-01', qty: 2 }],
    })
    expect(onSave.mock.calls[0]?.[0].id).toMatch(/^ln-/)
    expect(onSaved).toHaveBeenCalledOnce()
  })
})

describe('one loan', () => {
  it('keeps what is typed when a return arrives from the other device', async () => {
    const [loan] = loans([row])
    const view = (of: typeof loan) => (
      <LoanDetail
        loan={of!}
        items={items}
        movements={[...stock, row]}
        number={2}
        today="2026-12-23"
        onPayback={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    await mount(view(loan))
    const field = () => host.querySelector<HTMLInputElement>('[aria-label="رجع منه SCR-01"]')!
    type(field(), '1')
    const other = mov({
      id: 'ln-a-B-x-1',
      type: 'تسوية',
      qty: 1,
      docNumber: '2',
      source: { kind: 'manual', id: 'ln-a' },
    })
    await mount(view(loans([row, other])[0]))
    expect(field().value).toBe('1')
  })

  it('keeps a typed line that the other device paid off, and refuses it', async () => {
    const view = (of: ReturnType<typeof loans>[number] | undefined) => (
      <LoanDetail
        loan={of!}
        items={items}
        movements={[...stock, row]}
        number={2}
        today="2026-12-23"
        onPayback={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    const second = { ...row, id: 'ln-a-L2', itemCode: 'SCR-02', qty: -1 }
    const paid = mov({
      id: 'ln-a-B-x-1',
      type: 'تسوية',
      qty: 2,
      docNumber: '2',
      source: { kind: 'manual', id: 'ln-a' },
    })
    await mount(view(loans([row, second])[0]))
    const field = () => host.querySelector<HTMLInputElement>('[aria-label="رجع منه SCR-01"]')
    type(field()!, '1')
    await mount(view(loans([row, second, paid])[0]))
    expect(field()?.value).toBe('1')
    expect(host.querySelector('[aria-label="لسه ناقص"]')?.textContent).toContain('الباقي 0')
  })

  it('keeps the form while something is typed, when the other device pays the whole loan', async () => {
    const view = (rows: (typeof row)[]) => (
      <LoanDetail
        loan={loans(rows)[0]!}
        items={items}
        movements={[...stock, row]}
        number={2}
        today="2026-12-23"
        onPayback={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    const paid = mov({
      id: 'ln-a-B-x-1',
      type: 'تسوية',
      qty: 2,
      docNumber: '2',
      source: { kind: 'manual', id: 'ln-a' },
    })
    const field = () => host.querySelector<HTMLInputElement>('[aria-label="رجع منه SCR-01"]')
    await mount(view([row, paid]))
    expect(field()).toBeNull()
    await mount(view([row]))
    type(field()!, '1')
    await mount(view([row, paid]))
    expect(field()?.value).toBe('1')
    expect(host.querySelector('[aria-label="لسه ناقص"]')?.textContent).toContain('الباقي 0')
  })

  it('keeps a return being typed when the loan is left and opened again', async () => {
    const [loan] = loans([row])
    const onPayback = vi.fn().mockResolvedValue({ ok: true })
    const view = (
      <LoanDetail
        loan={loan!}
        items={items}
        movements={[...stock, row]}
        number={2}
        today="2026-12-23"
        onPayback={onPayback}
        onCancel={vi.fn()}
      />
    )
    const field = () => host.querySelector<HTMLInputElement>('[aria-label="رجع منه SCR-01"]')
    const reopen = async () => {
      act(() => root.unmount())
      root = createRoot(host)
      await mount(view)
    }
    await mount(view)
    type(field()!, '1')
    await reopen()
    expect(field()?.value).toBe('1')
    click(buttonByText(host, 'سجّل'))
    await flush()
    expect(onPayback).toHaveBeenCalledOnce()
    expect(field()?.value).toBe('')
    await reopen()
    expect(field()?.value).toBe('')
  })

  it('takes back all of it, and prints the permit', async () => {
    const onPayback = vi.fn((_p: PaybackInput) =>
      Promise.resolve({ ok: true as const, committed: Promise.resolve('acked' as const) }),
    )
    const [loan] = loans([row])
    await mount(
      <LoanDetail
        loan={loan!}
        items={items}
        movements={[...stock, row]}
        number={2}
        today="2026-12-23"
        onPayback={onPayback}
        onCancel={vi.fn()}
      />,
    )
    expect(host.querySelector('[data-testid="permit-paper"]')?.textContent).toContain(
      'إذن سلفة رقم 1',
    )
    click(buttonByText(host, 'كله رجع'))
    click(buttonByText(host, 'سجّل الرجوع'))
    await flush()
    expect(onPayback.mock.calls[0]?.[0]).toMatchObject({
      number: 2,
      lines: [{ itemCode: 'SCR-01', qty: 2 }],
    })
  })
})
