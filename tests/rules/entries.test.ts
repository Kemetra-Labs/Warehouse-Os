// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import {
  createEnv,
  entryMovement,
  issueBody,
  OWNER_UID,
  ownerDb,
  receiptBody,
  validEntry,
  validReceipt,
} from './helpers'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await createEnv()
})
afterAll(async () => {
  await env.cleanup()
})
beforeEach(async () => {
  await env.clearFirestore()
})

const receiptEntry = (over: Record<string, unknown> = {}) =>
  validEntry({
    kind: 'receipt',
    receipt: receiptBody(),
    movements: [entryMovement('r1-L1')],
    ...over,
  })

const cancelOf = (target: string, over: Record<string, unknown> = {}) =>
  validEntry({
    kind: 'cancel',
    target,
    reason: 'اتكرر',
    movements: [
      entryMovement(`rev-${target}-L1`, { type: 'تسوية', qty: -5, reverses: `${target}-L1` }),
    ],
    ...over,
  })

describe('entries are create-only', () => {
  it('the owner creates an entry once and reads it back', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertSucceeds(getDoc(doc(db, 'entries/r1')))
  })

  it('a second send of the same id is refused: nothing is ever applied twice', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertFails(setDoc(doc(db, 'entries/r1'), receiptEntry()))
  })

  it('an entry can be neither edited nor deleted', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertFails(updateDoc(doc(db, 'entries/r1'), { reason: 'x' }))
    await assertFails(deleteDoc(doc(db, 'entries/r1')))
  })
})

describe('stock counts', () => {
  const body = { businessDate: '2026-10-01', scope: '', lines: [] as unknown[] }
  const countEntry = (over: Record<string, unknown> = {}) =>
    validEntry({ kind: 'count', count: body, movements: [], ...over })

  it('accepts a count, with or without differences, and its cancel', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/k0'), countEntry()))
    const movements = [entryMovement('k1-SCR-01', { type: 'تسوية', qty: -2 })]
    await assertSucceeds(setDoc(doc(db, 'entries/k1'), countEntry({ movements })))
    await assertSucceeds(setDoc(doc(db, 'entries/cancel-k1'), cancelOf('k1')))
  })

  it('a cancel is empty only when the count changed nothing', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/k0'), countEntry()))
    await assertSucceeds(setDoc(doc(db, 'entries/cancel-k0'), cancelOf('k0', { movements: [] })))
    const movements = [entryMovement('k1-SCR-01', { type: 'تسوية', qty: -2 })]
    await assertSucceeds(setDoc(doc(db, 'entries/k1'), countEntry({ movements })))
    await assertFails(setDoc(doc(db, 'entries/cancel-k1'), cancelOf('k1', { movements: [] })))
  })

  it('refuses a count without its body, and a body on another kind', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'entries/k1'), countEntry({ count: null })))
    await assertFails(
      setDoc(doc(db, 'entries/k1'), countEntry({ count: { ...body, scope: null } })),
    )
    await assertFails(setDoc(doc(db, 'entries/m1'), validEntry({ count: body })))
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertFails(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1', { count: body })))
  })

  it('keeps an open count as a draft until it is posted', async () => {
    const db = ownerDb(env)
    const draft = { ...body, lines: {}, kind: 'count', status: 'draft' }
    await assertSucceeds(setDoc(doc(db, 'drafts/k1'), draft))
    await assertFails(setDoc(doc(db, 'drafts/k2'), { ...draft, lines: [] }))
    // Each device writes its own items, and the others stay.
    await assertSucceeds(
      setDoc(doc(db, 'drafts/k1'), { ...draft, lines: { A: 1 } }, { merge: true }),
    )
    await assertSucceeds(
      setDoc(doc(db, 'drafts/k1'), { ...draft, lines: { B: 2 } }, { merge: true }),
    )
    expect((await getDoc(doc(db, 'drafts/k1'))).data()?.lines).toEqual({ A: 1, B: 2 })
    await assertSucceeds(setDoc(doc(db, 'entries/k1'), countEntry()))
    await assertFails(setDoc(doc(db, 'drafts/k1'), draft))
  })
})

describe('entry shape', () => {
  it('accepts every kind with its own body', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertSucceeds(
      setDoc(
        doc(db, 'entries/b1'),
        validEntry({ kind: 'issue', issue: issueBody(), movements: [entryMovement('b1-L1')] }),
      ),
    )
    await assertSucceeds(setDoc(doc(db, 'entries/m1'), validEntry()))
    await assertSucceeds(
      setDoc(doc(db, 'entries/import-001'), validEntry({ kind: 'import', movements: [] })),
    )
  })

  it('refuses a body that does not belong to the kind, or a missing one', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'entries/r1'), receiptEntry({ receipt: null })))
    await assertFails(setDoc(doc(db, 'entries/r1'), receiptEntry({ issue: issueBody() })))
    await assertFails(setDoc(doc(db, 'entries/m1'), validEntry({ receipt: receiptBody() })))
  })

  it('refuses an unknown kind or key, a wrong author, a bad date or a late stamp', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'entries/x'), validEntry({ kind: 'gift' })))
    await assertFails(setDoc(doc(db, 'entries/x'), validEntry({ extra: 1 })))
    await assertFails(setDoc(doc(db, 'entries/x'), validEntry({ createdBy: 'someone-else' })))
    await assertFails(setDoc(doc(db, 'entries/x'), validEntry({ businessDate: '1/10/2026' })))
    await assertFails(
      setDoc(doc(db, 'entries/x'), validEntry({ postedAt: Timestamp.fromMillis(1000) })),
    )
  })

  it('a manual entry is exactly one movement', async () => {
    const db = ownerDb(env)
    const two = [entryMovement('a'), entryMovement('b')]
    await assertFails(setDoc(doc(db, 'entries/m2'), validEntry({ movements: two })))
  })

  it('import ids are import-NNN, and only an import may use them', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'entries/imp'), validEntry({ kind: 'import', movements: [] })))
    await assertFails(setDoc(doc(db, 'entries/import-009'), validEntry()))
  })

  it('keeps a restored entry its first posting time, as a timestamp only', async () => {
    const db = ownerDb(env)
    const first = Timestamp.fromMillis(Date.UTC(2026, 9, 1))
    await assertSucceeds(setDoc(doc(db, 'entries/m1'), validEntry({ originalPostedAt: first })))
    await assertFails(setDoc(doc(db, 'entries/m2'), validEntry({ originalPostedAt: 'old' })))
  })

  it('refuses more than 500 movements in one entry', async () => {
    const db = ownerDb(env)
    const many = Array.from({ length: 501 }, (_, i) => entryMovement(`i-${i}`))
    await assertFails(
      setDoc(doc(db, 'entries/import-001'), validEntry({ kind: 'import', movements: many })),
    )
  })
})

describe('cancels', () => {
  it('cancel-{id} is accepted once its target exists, and only once', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1')))
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertSucceeds(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1')))
    await assertFails(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1')))
  })

  it('needs a reason, a matching id, and at least one reversal', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertFails(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1', { reason: '' })))
    await assertFails(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1', { reason: null })))
    await assertFails(setDoc(doc(db, 'entries/cancel-r2'), cancelOf('r1')))
    await assertFails(setDoc(doc(db, 'entries/cancel-r1'), cancelOf('r1', { movements: [] })))
  })

  it('cancels only a receipt or an issue batch, never a manual entry or another cancel', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/m1'), validEntry()))
    await assertFails(setDoc(doc(db, 'entries/cancel-m1'), cancelOf('m1')))
  })

  it('a non-cancel entry may not take a cancel- id or a target', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'entries/cancel-x'), validEntry()))
    await assertFails(setDoc(doc(db, 'entries/m1'), validEntry({ target: 'r1' })))
  })
})

describe('drafts', () => {
  const draft = (over: Record<string, unknown> = {}) => ({
    ...validReceipt(),
    kind: 'receipt',
    ...over,
  })

  it('the owner saves, edits and deletes a draft', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'drafts/r1'), draft()))
    await assertSucceeds(setDoc(doc(db, 'drafts/r1'), draft({ supplier: 'إيجي فيكس' })))
    await assertSucceeds(deleteDoc(doc(db, 'drafts/r1')))
  })

  it('posting is one atomic write: the entry created and the draft deleted', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'drafts/r1'), draft()))
    const batch = writeBatch(db)
    batch.set(doc(db, 'entries/r1'), receiptEntry())
    batch.delete(doc(db, 'drafts/r1'))
    await assertSucceeds(batch.commit())
  })

  it('a late autosave cannot bring back the draft of a posted document', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'entries/r1'), receiptEntry()))
    await assertFails(setDoc(doc(db, 'drafts/r1'), draft()))
  })

  it('is a draft only: no posted status or time, a known kind and a sane body', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'drafts/r1'), draft({ status: 'posted' })))
    await assertFails(setDoc(doc(db, 'drafts/r1'), draft({ kind: 'other' })))
    await assertFails(setDoc(doc(db, 'drafts/r1'), draft({ businessDate: 'today' })))
  })

  it('non-owners cannot touch drafts or entries', async () => {
    const other = env.authenticatedContext('someone-else').firestore()
    await assertFails(setDoc(doc(other, 'drafts/r1'), draft()))
    await assertFails(setDoc(doc(other, 'entries/m1'), validEntry({ createdBy: 'someone-else' })))
    await assertFails(setDoc(doc(other, 'entries/m1'), validEntry({ createdBy: OWNER_UID })))
  })
})

describe('budget', () => {
  it('an import batch of five 400-movement entries fits in one write', async () => {
    const db = ownerDb(env)
    const batch = writeBatch(db)
    for (let n = 1; n <= 5; n += 1) {
      const movements = Array.from({ length: 400 }, (_, i) =>
        entryMovement(`imp-r${n * 1000 + i}`, { source: { kind: 'import', id: null, row: i } }),
      )
      batch.set(doc(db, `entries/import-00${n}`), validEntry({ kind: 'import', movements }))
    }
    await assertSucceeds(batch.commit())
  })
})
