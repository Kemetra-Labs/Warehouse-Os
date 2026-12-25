import { expect, it } from 'vitest'
import { z } from 'zod'
import { dropForm, keepForm, readKeptForm } from '../../../src/data/keptForms'

const schema = z.object({ qty: z.string() })
const DAY = 86_400_000

function storage(): Storage {
  const held = new Map<string, string>()
  return {
    get length() {
      return held.size
    },
    key: (i) => [...held.keys()][i] ?? null,
    getItem: (k) => held.get(k) ?? null,
    setItem: (k, v) => void held.set(k, v),
    removeItem: (k) => void held.delete(k),
    clear: () => held.clear(),
  }
}

it('gives back what was kept, with its day, until it is dropped', () => {
  const s = storage()
  expect(readKeptForm('a', schema, s)).toBeNull()
  keepForm('a', { form: { qty: '3' }, day: '2026-10-12' }, s)
  expect(readKeptForm('a', schema, s)).toEqual({ form: { qty: '3' }, day: '2026-10-12' })
  expect(readKeptForm('b', schema, s)).toBeNull()
  const mine = keepForm('a', { form: { qty: '3' }, day: '2026-10-12' }, s, Date.now() - 5)
  const other = keepForm('a', { form: { qty: '4' }, day: '2026-10-12' }, s)
  // Another tab has kept its own since: only that tab may drop it.
  dropForm('a', mine, s)
  dropForm('a', null, s)
  expect(readKeptForm('a', schema, s)?.form).toEqual({ qty: '4' })
  dropForm('a', other, s)
  expect(readKeptForm('a', schema, s)).toBeNull()
})

it('lets go of a form of another shape, or one that is long forgotten', () => {
  const s = storage()
  keepForm('a', { form: { qty: 3 }, day: '2026-10-12' }, s)
  expect(readKeptForm('a', schema, s)).toBeNull()
  keepForm('a', { form: { qty: '3' }, day: '2026-10-12' }, s, 0)
  expect(readKeptForm('a', schema, s, 59 * DAY)).not.toBeNull()
  expect(readKeptForm('a', schema, s, 61 * DAY)).toBeNull()
})

it('does without storage, or with one that is full', () => {
  const full: Storage = {
    ...storage(),
    setItem: () => {
      throw new Error('full')
    },
    removeItem: () => {
      throw new Error('blocked')
    },
    getItem: () => '{broken',
  }
  expect(keepForm('a', { form: {}, day: '' }, full)).toBeNull()
  dropForm('a', '{broken', full)
  expect(readKeptForm('a', schema, full)).toBeNull()
  expect(readKeptForm('a', schema, null)).toBeNull()
})
