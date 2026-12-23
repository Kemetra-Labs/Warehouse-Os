import { describe, expect, it } from 'vitest'
import { traceBatch } from '../../../src/domain/batchTrace'
import { describeDocument } from '../../../src/domain/itemHistory'
import type { MovementRow } from '../../../src/domain/entry'
import {
  isLoan,
  lentBatches,
  loanCancelProblems,
  loanProblems,
  loans,
  newLoanId,
  nextLoanNumber,
  paybackProblems,
  planLoan,
  planLoanCancel,
  planPayback,
  type LoanInput,
  type LoanSide,
  type PaybackInput,
  type PlannedLoanLine,
} from '../../../src/domain/loan'
import { expiryAlerts } from '../../../src/domain/reports'
import { entryMovementSchema } from '../../../src/domain/types'
import { item, mov, ts } from '../../helpers/exportFixtures'

const who = { uid: 'u', deviceId: 'd' }
const stock = [mov({ itemCode: 'SCR-01', qty: 5, batchNo: 'B-1', expiry: '2027-01' })]

const loan = (side: LoanSide = 'lent', over: Partial<LoanInput> = {}): LoanInput => ({
  id: newLoanId(side, 'x'),
  number: 1,
  hospital: ' مستشفى النور ',
  note: '',
  businessDate: '2026-10-12',
  lines: [{ itemCode: 'SCR-01', qty: 4, batchNo: null, expiry: null, priceMinor: 1_000 }],
  ...over,
})

const back = (qty: number, over: Partial<PaybackInput> = {}): PaybackInput => ({
  id: 'p1',
  number: 2,
  businessDate: '2026-10-13',
  lines: [{ itemCode: 'SCR-01', qty }],
  ...over,
})

const written = (plan: readonly PlannedLoanLine[]): MovementRow[] =>
  plan.map(({ id, movement }) => mov({ id, ...movement, postedAt: ts(1_760_000_000_000) }))

const check = (movements: readonly MovementRow[]) => ({ today: '2026-10-20', movements })

describe('a loan given', () => {
  const given = written(planLoan(loan(), who))
  const movements = [...stock, ...given]

  it('takes the pieces off as a تسوية that the rules and the schema accept', () => {
    const [line] = planLoan(loan(), who)
    expect(line?.movement).toMatchObject({
      qty: -4,
      supplier: 'مستشفى النور',
      reason: 'سلفة',
      docNumber: '1',
    })
    expect(entryMovementSchema.safeParse({ id: line?.id, ...line?.movement }).success).toBe(true)
    expect(given.every(isLoan)).toBe(true)
    expect(describeDocument(given[0]!)).toEqual({
      label: 'سلفة · مستشفى النور · إذن 1',
      link: '/loans/ln-x',
    })
  })

  it('refuses no hospital, and more than the store holds', () => {
    expect(loanProblems(loan(), check(stock))).toEqual([])
    expect(loanProblems(loan('lent', { hospital: ' ' }), check(stock))).toHaveLength(1)
    const over = loan('lent', { lines: [{ ...loan().lines[0]!, qty: 6 }] })
    expect(loanProblems(over, check(stock))).toEqual(['الصنف SCR-01: الرصيد 5 بس، ومكتوب 6.'])
    // Its own lines, already written, do not count against it.
    expect(loanProblems(loan(), check(movements))).toEqual([])
  })

  it('is owed until paid back, part by part, at its own price', () => {
    const [open] = loans(movements)
    expect(open).toMatchObject({ side: 'lent', left: 4, leftMinor: 4_000, paybacks: [] })
    expect(paybackProblems(open!, back(5), check(movements))).toEqual([
      'الصنف SCR-01: الباقي 4 بس، ومكتوب 5.',
    ])
    const part = written(planPayback(open!, back(3), who))
    expect(part[0]).toMatchObject({ qty: 3, priceMinor: 1_000, reason: 'رجوع سلفة' })
    const [after] = loans([...movements, ...part])
    expect(after).toMatchObject({ left: 1, over: 0, leftMinor: 1_000 })
    expect(after?.paybacks).toMatchObject([{ id: 'p1', number: 2, lines: [{ qty: 3 }] }])
    expect(nextLoanNumber([after!])).toBe(3)
    // The same permit sent again is not a second payment.
    expect(paybackProblems(after!, back(3), check([...movements, ...part]))).toEqual([])
  })

  it('refuses a payback dated before the loan', () => {
    const [open] = loans(movements)
    const early = back(1, { businessDate: '2026-10-11' })
    expect(paybackProblems(open!, early, check(movements))).toHaveLength(1)
  })

  it('says when two devices took back more than went', () => {
    const [open] = loans(movements)
    const twice = [
      ...written(planPayback(open!, back(3), who)),
      ...written(planPayback(open!, back(3, { id: 'p2' }), who)),
    ]
    expect(loans([...movements, ...twice])[0]).toMatchObject({ left: 0, over: 2 })
  })

  it('cannot be cancelled while something paid back stands', () => {
    const [open] = loans(movements)
    const all = [...movements, ...written(planPayback(open!, back(4), who))]
    const [paid] = loans(all)
    const input = { reason: 'غلط', today: '2026-10-20', movements: all, ...who }
    expect(loanCancelProblems(paid!, paid!, input)).toEqual([
      'في رد متسجّل على الإذن ده. الغيه الأول.',
    ])
    expect(loanCancelProblems(paid!, paid!.paybacks[0]!, input)).toEqual([])
    const undone = [...all, ...written(planLoanCancel(paid!.paybacks[0]!, input))]
    const [again] = loans(undone)
    expect(again).toMatchObject({ left: 4, cancelled: false })
    expect(again?.paybacks).toMatchObject([{ cancelled: true, cancelReason: 'غلط' }])
    const later = { ...input, movements: undone }
    expect(loanCancelProblems(again!, again!, later)).toEqual([])
    const gone = [...undone, ...written(planLoanCancel(again!, later))]
    expect(loans(gone)[0]).toMatchObject({ cancelled: true, left: 0 })
  })
})

describe('a loan taken', () => {
  const taken = written(planLoan(loan('borrowed'), who))

  it('adds the pieces, and gives back no more than the store holds', () => {
    expect(taken[0]).toMatchObject({ qty: 4, reason: 'استلاف' })
    expect(loanProblems(loan('borrowed'), check([]))).toEqual([])
    const spent = [...taken, mov({ type: 'صرف', qty: 3 })]
    const [open] = loans(spent)
    expect(paybackProblems(open!, back(2), check(spent))).toEqual([
      'الصنف SCR-01: الرصيد 1 بس، ومكتوب 2.',
    ])
    expect(written(planPayback(open!, back(1), who))[0]).toMatchObject({ qty: -1 })
  })

  it('cannot be cancelled once its pieces are gone', () => {
    const spent = [...taken, mov({ type: 'صرف', qty: 3 })]
    const [open] = loans(spent)
    const input = { reason: 'غلط', movements: spent }
    expect(loanCancelProblems(open!, open!, input)).toHaveLength(1)
  })
})

describe('a batch lent out', () => {
  const given = written(
    planLoan(
      loan('lent', {
        lines: [{ ...loan().lines[0]!, batchNo: 'B-1', expiry: '2027-01' }],
      }),
      who,
    ),
  )
  const received = mov({
    itemCode: 'SCR-01',
    qty: 5,
    batchNo: 'B-1',
    expiry: '2027-01',
    supplier: 'شركة',
    source: { kind: 'receipt', id: 'r1' },
  })

  it('is not said to be on the shelf, unless it may have come back', () => {
    expect(lentBatches([received, ...given])).toEqual([
      { itemCode: 'SCR-01', batchNo: 'B-1', expiry: '2027-01', qty: 4 },
    ])
    const [open] = loans([received, ...given])
    const part = written(planPayback(open!, back(3), who))
    expect(lentBatches([received, ...given, ...part])).toMatchObject([{ qty: 1 }])
    const [traced] = traceBatch({
      rows: [{ item: item('SCR-01'), balance: 1 }],
      movements: [received, ...given],
      issueBatches: [],
      batchNo: 'B-1',
    })
    expect(traced).toMatchObject({ lent: 4, atMost: 1, writtenOff: 0 })
    const [alert] = expiryAlerts(
      [{ item: item('SCR-01'), balance: 5 }],
      [received, ...given],
      '2026-12-23',
    )
    expect(alert).toMatchObject({ atMost: 1 })
  })
})

describe('what the review found', () => {
  const lentFrom = [{ ...loan().lines[0]!, batchNo: 'B-1', expiry: '2027-01' }]

  it('holds a lent batch to what came of it', () => {
    const more = [...stock, mov({ itemCode: 'SCR-01', qty: 20 })]
    const over = loan('lent', { lines: [{ ...lentFrom[0]!, qty: 9 }] })
    expect(loanProblems(over, check(more))).toEqual([
      'الصنف SCR-01: التشغيلة B-1 ما فيهاش غير 5، ومكتوب 9.',
    ])
  })

  it('calls a loan a loan whatever the note says, and each permit what it is', () => {
    const given = written(planLoan(loan('lent', { note: 'للعمليات' }), who))
    expect(describeDocument(given[0]!).label).toBe('سلفة · مستشفى النور · إذن 1 · للعمليات')
    const [open] = loans(given)
    const paid = written(planPayback(open!, back(1), who))
    expect(describeDocument(paid[0]!).label).toBe('رجوع سلفة · مستشفى النور · إذن 2')
  })

  it('writes the batch that came back on the payback', () => {
    const given = written(planLoan(loan('lent', { lines: lentFrom }), who))
    const [open] = loans(given)
    const same = back(1, {
      lines: [{ itemCode: 'SCR-01', qty: 1, batchNo: 'B-1', expiry: '2027-01' }],
    })
    expect(planPayback(open!, same, who)[0]?.movement).toMatchObject({
      batchNo: 'B-1',
      expiry: '2027-01',
    })
  })
})

describe('a note that looks like a payback', () => {
  it('is still the loan itself, on either side', () => {
    for (const [side, note, word] of [
      ['lent', 'رجوع سلفة', 'سلفة'],
      ['borrowed', 'رد استلاف', 'استلاف'],
    ] as const) {
      const [line] = written(planLoan(loan(side, { note }), who))
      expect(describeDocument(line!).label.startsWith(`${word} ·`)).toBe(true)
    }
  })
})

describe('a batch already gone', () => {
  const lines = [
    { itemCode: 'SCR-01', qty: 4, batchNo: 'B-9', expiry: '2027-05', priceMinor: 1_000 },
  ]
  const taken = written(planLoan(loan('borrowed', { lines }), who))
  const other = mov({ itemCode: 'SCR-01', qty: -4, batchNo: 'B-9', expiry: '2027-05' })
  const movements = [...stock, ...taken, other]
  const open = loans(movements)[0]!
  const refusal = 'الصنف SCR-01: التشغيلة B-9 ما فيهاش غير 0، ومكتوب 4.'

  it('stops a cancel that would leave the batch below nothing', () => {
    const input = { reason: 'غلط', movements }
    expect(loanCancelProblems(open, open, input)).toEqual([refusal])
  })

  it('stops a payback out of that batch', () => {
    const paid = back(4, {
      lines: [{ itemCode: 'SCR-01', qty: 4, batchNo: 'B-9', expiry: '2027-05' }],
    })
    expect(paybackProblems(open, paid, check(movements))).toEqual([refusal])
    expect(paybackProblems(open, back(4), check(movements))).toEqual([])
  })
})
