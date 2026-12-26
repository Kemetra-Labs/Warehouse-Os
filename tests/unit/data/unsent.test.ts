import { describe, expect, it } from 'vitest'
import type { OutboxEntry } from '../../../src/data/outbox'
import { CONFLICT_MESSAGE, ENTRY_KIND } from '../../../src/data/post'
import { describeUnsent, sortUnsent, stuckDocuments } from '../../../src/data/unsent'
import { issueEntry, receiptEntry } from '../../../src/domain/entry'
import { toPostBatch as toIssueBatch } from '../../../src/domain/issue'
import { addRequested } from '../../../src/domain/issueEdit'
import { newDraft, newLine, toPostBatch as toReceiptBatch } from '../../../src/domain/receipt'
import { draftOf, priced, stockOf } from '../../helpers/issueFixtures'

const CTX = { uid: 'owner', deviceId: 'dev' }
const A = priced('SCR-01', 1000)

function issuePayload() {
  const stock = stockOf([{ code: 'SCR-01', qty: 9 }])
  const draft = addRequested(draftOf({ number: 14 }), A, 3, stock)
  const batch = toIssueBatch(draft, { id: 'b1', items: [A], ...CTX })
  return { id: 'b1', entry: issueEntry(draft, batch, CTX), label: 'دفعة صرف 14', gtinLinks: [] }
}

function receiptPayload() {
  const draft = {
    ...newDraft('2026-10-12'),
    supplier: 'الهيئة',
    deliveryNo: 'D-7',
    lines: [{ ...newLine(1), itemCode: 'SCR-01', invoicedQty: 5, countedQty: 5, priceMinor: 1000 }],
  }
  const batch = toReceiptBatch(draft, {
    id: 'r1',
    items: [{ code: 'SCR-01', priceMinor: 1000, gtins: [] }],
    ...CTX,
  })
  return {
    id: 'r1',
    entry: receiptEntry(draft, batch, CTX),
    label: 'استلام إذن D-7',
    gtinLinks: [],
  }
}

const row = (over: Partial<OutboxEntry>): OutboxEntry => ({
  id: 'x',
  kind: ENTRY_KIND,
  payload: {},
  status: 'failed',
  error: 'permission-denied: no',
  createdAt: 5,
  ...over,
})

describe('describeUnsent', () => {
  it('summarises an issue batch with its lines and resolves item names', () => {
    const view = describeUnsent(row({ id: 'b1', payload: issuePayload() }), () => 'مسمار')
    expect(view).toMatchObject({
      kind: 'issue',
      title: 'دفعة صرف 14',
      subtitle: 'إيجي فيكس',
      businessDate: '2026-10-12',
      status: 'failed',
      error: 'permission-denied: no',
    })
    expect(view.lines).toEqual([
      expect.objectContaining({ itemCode: 'SCR-01', name: 'مسمار', type: 'صرف', qty: 3 }),
    ])
  })

  it('summarises a receipt', () => {
    const view = describeUnsent(row({ id: 'r1', payload: receiptPayload(), status: 'pending' }))
    expect(view).toMatchObject({
      kind: 'receipt',
      title: 'استلام إذن \u200F\u200ED-7\u200E\u200F',
      subtitle: 'الهيئة',
    })
    expect(view.lines).toHaveLength(1)
  })

  it('still shows a payload it cannot read', () => {
    const view = describeUnsent(row({ kind: 'receipt-post', payload: { draft: {} } }))
    expect(view).toMatchObject({ kind: 'unknown', title: 'مستند مش معروف', lines: [] })
  })
})

describe('a conflict', () => {
  it('is told apart from an ordinary refusal', () => {
    expect(describeUnsent(row({ error: `denied: ${CONFLICT_MESSAGE}` })).conflict).toBe(true)
    expect(describeUnsent(row({})).conflict).toBe(false)
    expect(describeUnsent(row({ error: null })).conflict).toBe(false)
  })
})

describe('sortUnsent', () => {
  it('puts failed first, then waiting, then reviewed, each oldest first', () => {
    const views = [
      describeUnsent(row({ id: 'seen', status: 'reviewed', createdAt: 0 })),
      describeUnsent(row({ id: 'p-new', status: 'pending', createdAt: 9 })),
      describeUnsent(row({ id: 'f-new', status: 'failed', createdAt: 8 })),
      describeUnsent(row({ id: 'p-old', status: 'pending', createdAt: 1 })),
      describeUnsent(row({ id: 'f-old', status: 'failed', createdAt: 2 })),
    ]
    expect(sortUnsent(views).map((v) => v.id)).toEqual(['f-old', 'f-new', 'p-old', 'p-new', 'seen'])
  })
})

describe('stuckDocuments', () => {
  const NOW = 10 * 86_400_000
  const row = (hoursAgo: number, status: OutboxEntry['status'] = 'pending') => ({
    status,
    createdAt: NOW - hoursAgo * 3_600_000,
  })

  it('counts what has waited a day or more, refused ones too, and the age of the oldest', () => {
    expect(stuckDocuments([row(2), row(24), row(75, 'failed')], NOW)).toEqual({ count: 2, days: 3 })
  })

  it('leaves out what is fresh or already reviewed', () => {
    expect(stuckDocuments([row(23), row(90, 'reviewed')], NOW)).toEqual({ count: 0, days: 0 })
  })
})
