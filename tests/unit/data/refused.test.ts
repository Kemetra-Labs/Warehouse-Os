import { describe, expect, it } from 'vitest'
import type { OutboxEntry } from '../../../src/data/outbox'
import { CONFLICT_MESSAGE, ENTRY_KIND } from '../../../src/data/post'
import {
  explainRefusal,
  refusedTogether,
  strayReturns,
  type StoreView,
} from '../../../src/data/refused'
import { buildManualMovement } from '../../../src/domain/adjust'
import type { StoredDraft, StoredEntry } from '../../../src/domain/entry'
import { issueEntry, manualEntry, receiptEntry } from '../../../src/domain/entry'
import { toDraftDoc as issueDoc, toPostBatch as toIssueBatch } from '../../../src/domain/issue'
import { addRequested } from '../../../src/domain/issueEdit'
import {
  newDraft,
  newLine,
  toDraftDoc as receiptDoc,
  toPostBatch as toReceiptBatch,
} from '../../../src/domain/receipt'
import type { NewEntry } from '../../../src/domain/types'
import { draftOf, priced, stockOf } from '../../helpers/issueFixtures'

const CTX = { uid: 'owner', deviceId: 'dev' }
const TODAY = '2026-10-12'
const DENIED = 'permission-denied: Missing or insufficient permissions.'
const STORE: StoreView = { uid: 'owner', entries: [], drafts: [] }

const receipt = {
  ...newDraft(TODAY),
  supplier: 'الهيئة',
  deliveryNo: 'D-7',
  lines: [{ ...newLine(1), itemCode: 'SCR-01', invoicedQty: 5, countedQty: 5, priceMinor: 1000 }],
}
const receiptPosted = receiptEntry(
  receipt,
  toReceiptBatch(receipt, {
    id: 'r1',
    items: [{ code: 'SCR-01', priceMinor: 1000, gtins: [] }],
    ...CTX,
  }),
  CTX,
)
const receiptDraft = (over: object = {}): StoredDraft => ({
  ...receiptDoc({ ...receipt, ...over }),
  id: 'r1',
  kind: 'receipt',
  status: 'draft',
  lines: receipt.lines,
})

const A = priced('SCR-01', 1000)
const issue = addRequested(draftOf({ number: 14 }), A, 3, stockOf([{ code: 'SCR-01', qty: 9 }]))
// Posted after its price went up: the entry holds the new one, the draft still the old.
const dearer = { ...A, priceMinor: 1500 }
const issuePosted = issueEntry(
  issue,
  toIssueBatch(issue, { id: 'b1', items: [dearer], ...CTX }),
  CTX,
)

const adjustment = (id: string, over: object = {}): NewEntry =>
  manualEntry(id, {
    ...buildManualMovement(
      {
        kind: 'adjust',
        itemCode: 'SCR-01',
        qty: -2,
        batchNo: null,
        expiry: null,
        priceMinor: 1000,
        reason: 'تالف',
        businessDate: TODAY,
      },
      { ...CTX, today: TODAY },
    ),
    ...over,
  })

const cancel = (over: Partial<NewEntry> = {}): NewEntry => ({
  ...adjustment('rev-r1-L1', { reverses: 'r1-L1', source: { kind: 'receipt', id: 'r1' } }),
  kind: 'cancel',
  target: 'r1',
  reason: 'غلط',
  ...over,
})

const row = (id: string, entry: NewEntry | null, error = DENIED): OutboxEntry => ({
  id,
  kind: ENTRY_KIND,
  payload: entry ? { id, entry, label: '', gtinLinks: [] } : {},
  status: 'failed',
  error,
  createdAt: 1,
})
const held = (id: string, entry: NewEntry, ms = 0): StoredEntry => ({
  ...entry,
  id,
  postedAt: new Date(ms),
  originalPostedAt: null,
})

describe('why a document was refused', () => {
  const cause = (r: OutboxEntry, store: Partial<StoreView> = {}) =>
    explainRefusal(r, { ...STORE, ...store }).cause

  it('finds nothing wrong in a sound document: the rules are the likely reason', () => {
    expect(explainRefusal(row('r1', receiptPosted), STORE)).toMatchObject({
      cause: 'rules',
      canRetry: true,
    })
    expect(cause(row('b1', issuePosted))).toBe('rules')
    expect(cause(row('m1', adjustment('m1')))).toBe('rules')
    expect(cause(row('m1', adjustment('m1'), 'internal: boom'))).toBe('other')
  })

  it('tells the network and the sign-in from a refusal', () => {
    const lost = `${DENIED}: unavailable: offline`
    expect(cause(row('r1', receiptPosted, lost))).toBe('unsure')
    expect(cause(row('r1', receiptPosted, 'unauthenticated: x'))).toBe('signed-out')
  })

  it('a document that the server has by now can only be asked about again', () => {
    const store = { ...STORE, entries: [held('r1', receiptPosted)] }
    expect(explainRefusal(row('r1', receiptPosted), store)).toEqual({
      cause: 'unsure',
      canRetry: true,
      onServer: true,
      fix: null,
    })
  })

  it('names what sending again cannot mend', () => {
    const many = Array.from({ length: 501 }, () => receiptPosted.movements[0]!)
    const cases: [OutboxEntry, string][] = [
      [row('r1', null), 'unreadable'],
      [row('r1', receiptPosted, `x: ${CONFLICT_MESSAGE}`), 'conflict'],
      [row('r1', { ...receiptPosted, createdBy: 'someone' }), 'account'],
      [row('r1', { ...receiptPosted, movements: many }), 'too-large'],
      [row('r1', { ...receiptPosted, businessDate: '12/10' }), 'invalid'],
      [row('cancel-r1', cancel()), 'no-target'],
    ]
    for (const [r, expected] of cases) {
      expect(explainRefusal(r, STORE)).toMatchObject({ cause: expected, canRetry: false })
    }
    const entries = [held('r1', receiptPosted)]
    expect(cause(row('cancel-r1', cancel()), { entries })).toBe('rules')
    expect(cause(row('cancel-r1', cancel({ reason: 'x'.repeat(501) })), { entries })).toBe(
      'long-reason',
    )
  })
})

describe('how it can be fixed', () => {
  const fix = (r: OutboxEntry, store: Partial<StoreView> = {}) =>
    explainRefusal(r, { ...STORE, ...store })

  it('a receipt or an issue goes back to its draft', () => {
    expect(fix(row('r1', receiptPosted)).fix).toEqual({
      kind: 'draft',
      path: '/receive/r1',
      draft: 'none',
    })
    expect(fix(row('r1', receiptPosted), { drafts: [receiptDraft()] }).fix).toMatchObject({
      draft: 'same',
    })
    const draft: StoredDraft = {
      ...issueDoc(issue),
      id: 'b1',
      kind: 'issue',
      status: 'draft',
      permits: [...issue.permits],
      requested: [...issue.requested],
      issued: [...issue.issued],
    }
    expect(fix(row('b1', issuePosted), { drafts: [draft] }).fix).toMatchObject({
      path: '/issue/b1',
      draft: 'same',
    })
  })

  it('a draft edited since is never overtaken by sending the old content', () => {
    const drafts = [receiptDraft({ deliveryNo: 'D-8' })]
    expect(fix(row('r1', receiptPosted), { drafts })).toMatchObject({
      canRetry: false,
      fix: { draft: 'edited' },
    })
  })

  it('a count is the same when its counted pieces are, whichever device counted them', () => {
    const line = {
      itemCode: 'SCR-01',
      countedQty: 4,
      bookQty: 5,
      bookMoves: 1,
      bookSum: 1,
      priceMinor: 1000,
      countedAtMs: 10,
      reason: null,
    }
    const body = { businessDate: TODAY, scope: '', lines: [{ ...line, reason: 'جرد' }] }
    const entry: NewEntry = { ...adjustment('c1'), kind: 'count', count: body }
    const draft = (countedQty: number): StoredDraft => ({
      id: 'c1',
      kind: 'count',
      status: 'draft',
      businessDate: TODAY,
      scope: '',
      lines: { phone: { 'SCR-01': { ...line, countedQty } } },
    })
    expect(fix(row('c1', entry), { drafts: [draft(4)] }).fix).toMatchObject({ draft: 'same' })
    // Its difference was from the balance of that moment: it is reviewed, not just sent.
    expect(fix(row('c1', entry), { drafts: [draft(4)] }).canRetry).toBe(false)
    expect(fix(row('c1', entry), { drafts: [draft(3)] }).fix).toMatchObject({ draft: 'edited' })
  })

  it('an adjustment opens its form; a cancel and a return open their document', () => {
    expect(fix(row('m1', adjustment('m1'))).fix).toEqual({
      kind: 'form',
      path: '/items/SCR-01/adjust?fix=m1',
    })
    const entries = [held('r1', receiptPosted), held('b1', issuePosted)]
    expect(fix(row('cancel-r1', cancel()), { entries }).fix).toEqual({
      kind: 'open',
      path: '/receive/r1',
    })
    const back = adjustment('ret-b1-L1-0-1', {
      type: 'مرتجع',
      qty: 1,
      source: { kind: 'manual', id: 'b1' },
    })
    expect(fix(row('ret-b1-L1-0-1', back), { entries }).fix).toMatchObject({ path: '/issue/b1' })
    expect(fix(row('ret-b1-L1-0-1', back))).toMatchObject({ cause: 'no-target', fix: null })
  })

  it('a line of a permit opens the permit once the server has a part of it', () => {
    const line = (n: number) => adjustment(`sr-u-L${n}`, { source: { kind: 'manual', id: 'sr-u' } })
    expect(fix(row('sr-u-L1', line(1))).fix).toBeNull()
    const entries = [held('sr-u-L2', line(2))]
    expect(fix(row('sr-u-L1', line(1)), { entries }).fix).toEqual({
      kind: 'open',
      path: '/company-return/sr-u',
    })
  })
})

describe('what went stale is never sent as it is', () => {
  const retry = (r: OutboxEntry, entries: StoredEntry[]) => explainRefusal(r, { ...STORE, entries })
  const from = (id: string) => ({ source: { kind: 'manual' as const, id } })
  const back = (id: string, qty: number) => adjustment(id, { type: 'مرتجع', qty, ...from('b1') })
  const batch = held('b1', issuePosted)
  const issued = issuePosted.movements[0]!.id

  it('a return, once its batch was cancelled or something else came back', () => {
    const id = `ret-${issued}-0-2`
    const refused = row(id, back(id, 2))
    expect(retry(refused, [batch])).toMatchObject({ cause: 'rules', canRetry: true })
    const other = `ret-${issued}-0-1`
    for (const e of [held('cancel-b1', cancel({ target: 'b1' })), held(other, back(other, 1))]) {
      expect(retry(refused, [batch, e])).toMatchObject({ cause: 'stale', canRetry: false })
    }
  })

  it('a cancel, once something came back of the batch', () => {
    const undo = adjustment(`rev-${issued}`, { reverses: issued })
    const refused = row('cancel-b1', { ...undo, kind: 'cancel', target: 'b1', reason: 'غلط' })
    expect(retry(refused, [batch]).cause).toBe('rules')
    const id = `ret-${issued}-0-1`
    expect(retry(refused, [batch, held(id, back(id, 1))])).toMatchObject({
      cause: 'stale',
      canRetry: false,
    })
  })

  it('a line of a cancelled permit, and a payback after a later one', () => {
    const line = row('sr-u-L1', adjustment('sr-u-L1', from('sr-u')))
    const landed = held('sr-u-L2', adjustment('sr-u-L2', from('sr-u')))
    expect(retry(line, [landed]).cause).toBe('rules')
    const undo = adjustment('rev-sr-u-L2', { ...from('sr-u'), reverses: 'sr-u-L2' })
    expect(retry(line, [landed, held('rev-sr-u-L2', undo)]).cause).toBe('stale')

    const payback = (p: string) => adjustment(`ln-u-B-${p}-1`, from('ln-u'))
    const refused = row('ln-u-B-p-1', payback('p'))
    expect(retry(refused, [held('ln-u-B-o-1', payback('o'), 0)]).cause).toBe('rules')
    expect(retry(refused, [held('ln-u-B-q-1', payback('q'), 5)]).cause).toBe('stale')
  })

  it('a shelf count, once the item moved', () => {
    const refused = row('m1', adjustment('m1', { reason: 'عدّ الرف: 3' }))
    expect(retry(refused, []).cause).toBe('rules')
    expect(retry(refused, [held('m2', adjustment('m2'), 5)]).cause).toBe('stale')
  })
})

it('refused lines of one permit go together, apart from its cancel and other permits', () => {
  const line = (id: string, source: string) =>
    row(id, adjustment(id, { source: { kind: 'manual', id: source } }))
  const rows = [
    line('sr-u-L1', 'sr-u'),
    line('sr-u-L12', 'sr-u'),
    { ...line('sr-u-L3', 'sr-u'), status: 'pending' as const },
    line('rev-sr-u-L1', 'sr-u'),
    line('ln-u-L1', 'ln-u'),
    line('ln-u-B-p-1', 'ln-u'),
    row('m1', adjustment('m1')),
  ]
  const ids = (id: string) => refusedTogether(rows, id).map((r) => r.id)
  expect(ids('sr-u-L1')).toEqual(['sr-u-L1', 'sr-u-L12'])
  expect(ids('rev-sr-u-L1')).toEqual(['rev-sr-u-L1'])
  expect(ids('ln-u-L1')).toEqual(['ln-u-L1'])
  expect(ids('m1')).toEqual(['m1'])
  expect(ids('gone')).toEqual([])
})

it('counts the returns the store took of a batch it refused', () => {
  const back = { type: 'مرتجع', source: { id: 'b1' } }
  expect(strayReturns('b1', [back, { type: 'صرف', source: { id: 'b1' } }])).toBe(1)
})
