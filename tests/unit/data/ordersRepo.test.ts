import { beforeEach, expect, it, vi } from 'vitest'
import { deleteOrder, saveOrders } from '../../../src/data/repos/orders'
import { deleteDraftDoc } from '../../../src/data/repos/entries'
import { syncStore } from '../../../src/data/sync'

const mocks = vi.hoisted(() => ({
  batches: [] as {
    set: ReturnType<typeof vi.fn>
    delete: ReturnType<typeof vi.fn>
    commit: () => Promise<void>
  }[],
  remove: vi.fn(),
}))
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  deleteDoc: mocks.remove,
  writeBatch: () => {
    const batch = { set: vi.fn(), delete: vi.fn(), commit: () => Promise.resolve() }
    mocks.batches.push(batch)
    return batch
  },
}))

beforeEach(() => {
  mocks.batches = []
  mocks.remove.mockReset().mockResolvedValue(undefined)
})

it('keeps one order per item, in batches Firestore takes', async () => {
  const orders = Array.from({ length: 451 }, (_, i) => ({
    itemCode: `I-${i}`,
    qty: 2,
    orderedOn: '2026-12-01',
    known: [],
  }))
  await saveOrders(orders)
  expect(mocks.batches.map((b) => b.set.mock.calls.length)).toEqual([225, 225, 1])
  expect(mocks.batches[0]?.set).toHaveBeenCalledWith('orders/I-0', {
    itemCode: 'I-0',
    qty: 2,
    orderedOn: '2026-12-01',
    known: [],
  })
})

const past = {
  id: 'SCR-01_2026-12-01',
  itemCode: 'SCR-01',
  qty: 2,
  orderedOn: '2026-12-01',
  known: [],
  closedOn: '2026-12-20',
  gaveUp: false,
}

it('puts the replaced order away in the batch of the new one', async () => {
  const next = { itemCode: 'SCR-01', qty: 4, orderedOn: '2026-12-20', known: [] }
  await saveOrders([next, { ...next, itemCode: 'SCR-02' }], [past])
  expect(mocks.batches[0]?.set.mock.calls).toEqual([
    ['orders/SCR-01', next],
    ['pastOrders/SCR-01_2026-12-01', past],
    ['orders/SCR-02', { ...next, itemCode: 'SCR-02' }],
  ])
})

it('drops an order the company will not bring, and puts it away at once', async () => {
  await deleteOrder('SCR-01', { ...past, gaveUp: true })
  expect(mocks.batches[0]?.set).toHaveBeenCalledWith('pastOrders/SCR-01_2026-12-01', {
    ...past,
    gaveUp: true,
  })
  expect(mocks.batches[0]?.delete).toHaveBeenCalledWith('orders/SCR-01')
  expect(mocks.remove).not.toHaveBeenCalled()
})

it('drops an order', async () => {
  await deleteOrder('SCR-01')
  expect(mocks.remove).toHaveBeenCalledExactlyOnceWith('orders/SCR-01')
})

it('a delete counts as waiting until the server answers', async () => {
  let answer = (): void => undefined
  mocks.remove.mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)))
  for (const remove of [() => deleteOrder('SCR-01'), () => deleteDraftDoc('d1')]) {
    const write = remove()
    expect(syncStore.pendingCount()).toBe(1)
    answer()
    await write
    expect(syncStore.pendingCount()).toBe(0)
  }
})
