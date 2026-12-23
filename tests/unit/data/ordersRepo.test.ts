import { beforeEach, expect, it, vi } from 'vitest'
import { deleteOrder, saveOrders } from '../../../src/data/repos/orders'
import { deleteDraftDoc } from '../../../src/data/repos/entries'
import { syncStore } from '../../../src/data/sync'

const mocks = vi.hoisted(() => ({
  batches: [] as { set: ReturnType<typeof vi.fn>; commit: () => Promise<void> }[],
  remove: vi.fn(),
}))
vi.mock('../../../src/data/firebase', () => ({ getFirebase: () => ({ db: {} }) }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  deleteDoc: mocks.remove,
  writeBatch: () => {
    const batch = { set: vi.fn(), commit: () => Promise.resolve() }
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
  expect(mocks.batches.map((b) => b.set.mock.calls.length)).toEqual([450, 1])
  expect(mocks.batches[0]?.set).toHaveBeenCalledWith('orders/I-0', {
    itemCode: 'I-0',
    qty: 2,
    orderedOn: '2026-12-01',
    known: [],
  })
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
