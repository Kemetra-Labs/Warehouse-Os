// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  arrayUnion,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { createEnv, ownerDb, validItem } from './helpers'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await createEnv()
})
afterAll(async () => {
  await env.cleanup()
})
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'items/SCR-01'), { code: 'SCR-01', page: 1 })
    await setDoc(doc(db, 'entries/e1'), { kind: 'manual' })
    await setDoc(doc(db, 'drafts/d1'), { kind: 'receipt' })
    await setDoc(doc(db, 'movements/m1'), { qty: 1 })
    await setDoc(doc(db, 'receipts/r1'), { status: 'draft' })
    await setDoc(doc(db, 'issueBatches/b1'), { status: 'draft' })
    await setDoc(doc(db, 'settings/app'), { coverageMonths: 1.5 })
  })
})

const PATHS = [
  'items/SCR-01',
  'entries/e1',
  'drafts/d1',
  'movements/m1',
  'receipts/r1',
  'issueBatches/b1',
  'settings/app',
  'photos/SCR-01',
  'photoFiles/SCR-01',
  'invoicePages/p1',
  'invoiceFiles/p1',
  'signedPages/p1',
  'signedFiles/p1',
  'orders/SCR-01',
  'pastOrders/SCR-01_2026-10-12',
  'kits/k1',
  'settlements/s1',
  'parityWeeks/2026-10-10',
  'other/x',
]

describe('rules test 1: signed out', () => {
  it.each(PATHS)('denies read, write and delete on %s', async (path) => {
    const db = env.unauthenticatedContext().firestore()
    await assertFails(getDoc(doc(db, path)))
    await assertFails(setDoc(doc(db, `${path}-new`), { a: 1 }))
    await assertFails(updateDoc(doc(db, path), { a: 1 }))
    await assertFails(deleteDoc(doc(db, path)))
  })
})

describe('rules test 2: signed-in non-owner', () => {
  it.each(PATHS)('denies read, write and delete on %s', async (path) => {
    const db = env.authenticatedContext('someone-else').firestore()
    await assertFails(getDoc(doc(db, path)))
    await assertFails(setDoc(doc(db, `${path}-new`), { a: 1 }))
    await assertFails(updateDoc(doc(db, path), { a: 1 }))
    await assertFails(deleteDoc(doc(db, path)))
  })

  it('denies a non-owner creating an otherwise valid item', async () => {
    const db = env.authenticatedContext('someone-else').firestore()
    await assertFails(setDoc(doc(db, 'items/SCR-09'), validItem('SCR-09')))
  })
})

describe('owner access', () => {
  it('can read items, entries, drafts and settings', async () => {
    const db = ownerDb(env)
    await assertSucceeds(getDoc(doc(db, 'items/SCR-01')))
    await assertSucceeds(getDoc(doc(db, 'entries/e1')))
    await assertSucceeds(getDoc(doc(db, 'drafts/d1')))
    await assertSucceeds(getDoc(doc(db, 'settings/app')))
  })

  it('cannot touch unlisted collections, nor the retired v1 ones', async () => {
    for (const path of ['other/x', 'movements/m1', 'receipts/r1', 'issueBatches/b1']) {
      await assertFails(getDoc(doc(ownerDb(env), path)))
      await assertFails(setDoc(doc(ownerDb(env), `${path}-new`), { a: 1 }))
    }
  })
})

describe('rules test 9: items', () => {
  it('owner can create a valid item and edit it', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'items/SCR-02'), validItem('SCR-02', { page: 2 })))
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-02'), { priceMinor: 20000 }))
  })

  it('accepts a hand-set price with its time, and a GTIN a receipt links', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'items/SCR-02'), validItem('SCR-02', { page: 2 })))
    const ref = doc(db, 'items/SCR-02')
    await assertSucceeds(
      updateDoc(ref, {
        priceMinor: 21000,
        priceSetAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    )
    await assertSucceeds(
      updateDoc(ref, { gtins: arrayUnion('6221234567890'), updatedAt: serverTimestamp() }),
    )
    await assertFails(updateDoc(ref, { priceSetAt: 'yesterday' }))
  })

  it('rejects an item whose code differs from its id, page 0, or negative price', async () => {
    const db = ownerDb(env)
    await assertFails(setDoc(doc(db, 'items/SCR-03'), validItem('SCR-04')))
    await assertFails(setDoc(doc(db, 'items/SCR-03'), validItem('SCR-03', { page: 0 })))
    await assertFails(setDoc(doc(db, 'items/SCR-03'), validItem('SCR-03', { priceMinor: -1 })))
  })

  it('cannot delete an item', async () => {
    await assertFails(deleteDoc(doc(ownerDb(env), 'items/SCR-01')))
  })

  it('cannot change the code of an item', async () => {
    const db = ownerDb(env)
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'items/SCR-05'), validItem('SCR-05', { page: 5 }))
    })
    await assertFails(updateDoc(doc(db, 'items/SCR-05'), { code: 'SCR-06' }))
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-05'), { active: false }))
  })

  it('lets an item carry an authority code (8-9 digits) or null, and nothing else', async () => {
    const db = ownerDb(env)
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'items/SCR-07'), validItem('SCR-07', { page: 7 }))
    })
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-07'), { authorityCode: '70000409' }))
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-07'), { authorityCode: '150004771' }))
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-07'), { authorityCode: null }))
    await assertFails(updateDoc(doc(db, 'items/SCR-07'), { authorityCode: '1234567' }))
    await assertFails(updateDoc(doc(db, 'items/SCR-07'), { authorityCode: 70000409 }))
    await assertFails(updateDoc(doc(db, 'items/SCR-07'), { somethingElse: 'x' }))
  })

  it('takes the place of an item as text only', async () => {
    const db = ownerDb(env)
    await setDoc(doc(db, 'items/SCR-08'), validItem('SCR-08'))
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-08'), { location: 'رف 3' }))
    await assertSucceeds(updateDoc(doc(db, 'items/SCR-08'), { location: '' }))
    await assertFails(updateDoc(doc(db, 'items/SCR-08'), { location: 3 }))
  })

  it('accepts the exact write of the authority-code import: a batch of {authorityCode, updatedAt}', async () => {
    const db = ownerDb(env)
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'items/SCR-10'), validItem('SCR-10', { page: 10 }))
      await setDoc(doc(ctx.firestore(), 'items/SCR-11'), validItem('SCR-11', { page: 11 }))
    })
    const stamp = (): Record<string, unknown> => ({ updatedAt: serverTimestamp() })
    const good = writeBatch(db)
    good.update(doc(db, 'items/SCR-10'), { authorityCode: '70000410', ...stamp() })
    good.update(doc(db, 'items/SCR-11'), { authorityCode: '150004772', ...stamp() })
    await assertSucceeds(good.commit())
    const kept = (await getDoc(doc(db, 'items/SCR-10'))).data()
    expect(kept).toMatchObject({ authorityCode: '70000410', priceMinor: 12550, page: 10 })

    // One bad code fails the whole batch, so nothing is half-applied.
    const bad = writeBatch(db)
    bad.update(doc(db, 'items/SCR-10'), { authorityCode: '70000411', ...stamp() })
    bad.update(doc(db, 'items/SCR-11'), { authorityCode: '12345', ...stamp() })
    await assertFails(bad.commit())
    expect((await getDoc(doc(db, 'items/SCR-10'))).data()?.authorityCode).toBe('70000410')
  })

  it('does not let the authority-code write turn into a code or page change', async () => {
    const db = ownerDb(env)
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'items/SCR-12'), validItem('SCR-12', { page: 12 }))
    })
    await assertFails(
      updateDoc(doc(db, 'items/SCR-12'), { code: 'SCR-13', authorityCode: '70000412' }),
    )
    await assertFails(updateDoc(doc(db, 'items/SCR-12'), { page: 0, authorityCode: '70000412' }))
  })

  it('accepts a new item created with an authority code', async () => {
    await assertSucceeds(
      setDoc(
        doc(ownerDb(env), 'items/SCR-08'),
        validItem('SCR-08', { page: 8, authorityCode: '70000409' }),
      ),
    )
  })
})

describe('settings', () => {
  it('owner can create and update settings/app but not delete it', async () => {
    const db = ownerDb(env)
    await assertSucceeds(setDoc(doc(db, 'settings/app'), { coverageMonths: 2 }))
    await assertSucceeds(updateDoc(doc(db, 'settings/app'), { defaultReorder: 6 }))
    await assertFails(deleteDoc(doc(db, 'settings/app')))
  })

  it('a restore can put the import mark and the pasted rows into a fresh database', async () => {
    const db = ownerDb(env)
    await env.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), 'settings/app'))
    })
    await assertSucceeds(
      setDoc(
        doc(db, 'settings/app'),
        {
          coverageMonths: 2,
          defaultReorder: 7,
          lastLedgerExportAt: new Date(0),
          workbookImport: { importedAt: new Date(0), movementCount: 232, fileName: 'a.xlsx' },
          lastLedgerExportedIds: arrayUnion('r1-L1', 'r2-L1'),
        },
        { merge: true },
      ),
    )
  })

  it('owner can record exported ledger ids and the backup time (no rules change needed)', async () => {
    const db = ownerDb(env)
    // The first export of a fresh project: settings/app may not exist yet.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), 'settings/app'))
    })
    const ref = doc(db, 'settings/app')
    await assertSucceeds(
      setDoc(
        ref,
        { lastLedgerExportedIds: arrayUnion('a', 'b'), lastLedgerExportAt: serverTimestamp() },
        { merge: true },
      ),
    )
    // A second export (or a second device) unions in; nothing is rewritten.
    await assertSucceeds(
      setDoc(ref, { lastLedgerExportedIds: arrayUnion('b', 'c') }, { merge: true }),
    )
    await assertSucceeds(setDoc(ref, { lastBackupAt: serverTimestamp() }, { merge: true }))
    const data = (await getDoc(ref)).data() ?? {}
    expect(data.lastLedgerExportedIds).toEqual(['a', 'b', 'c'])
    expect(data.lastLedgerExportAt).toBeDefined()
    expect(data.lastBackupAt).toBeDefined()
  })

  it('a signed-in non-owner cannot touch the exported ids', async () => {
    const other = env.authenticatedContext('someone-else').firestore()
    await assertFails(
      setDoc(
        doc(other, 'settings/app'),
        { lastLedgerExportedIds: arrayUnion('x') },
        { merge: true },
      ),
    )
  })

  it('owner cannot write other settings documents', async () => {
    await assertFails(setDoc(doc(ownerDb(env), 'settings/other'), { a: 1 }))
  })

  it('refuses an unknown key or a wrong type in settings/app', async () => {
    const ref = doc(ownerDb(env), 'settings/app')
    await assertFails(setDoc(ref, { anything: true }, { merge: true }))
    await assertFails(setDoc(ref, { defaultReorder: 'five' }, { merge: true }))
    await assertFails(setDoc(ref, { coverageMonths: 0 }, { merge: true }))
    await assertFails(setDoc(ref, { workbookImport: 'yes' }, { merge: true }))
  })
})
