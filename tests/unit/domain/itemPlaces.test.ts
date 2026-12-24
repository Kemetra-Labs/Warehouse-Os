import { describe, expect, it } from 'vitest'
import {
  buildItem,
  compareByLocation,
  draftFromItem,
  locationsOf,
  LONG_LOCATION,
  validateItemDraft,
} from '../../../src/domain/items'
import { item } from '../../helpers/receiptFixtures'

const codes = (items: readonly { readonly code: string }[]): string[] => items.map((i) => i.code)

describe('the order of places', () => {
  it('goes shelf by shelf, then by page, with unplaced items last', () => {
    const items = [
      item('AAA-01', { page: 1 }),
      item('AAA-02', { page: 2, location: 'رف 10' }),
      item('AAA-03', { page: 4, location: 'رف 2' }),
      item('AAA-04', { page: 3, location: 'رف 2' }),
      item('AAA-05', { page: 5, location: '' }),
    ]
    expect(codes([...items].sort(compareByLocation))).toEqual([
      'AAA-04',
      'AAA-03',
      'AAA-02',
      'AAA-01',
      'AAA-05',
    ])
    expect(locationsOf(items)).toEqual(['رف 2', 'رف 10'])
  })

  it('keeps two spellings of a number apart', () => {
    const items = [
      item('AAA-01', { page: 1, location: 'رف 2' }),
      item('AAA-02', { page: 2, location: 'رف 02' }),
      item('AAA-03', { page: 3, location: 'رف 2' }),
    ]
    const places = items.sort(compareByLocation).map((i) => i.location)
    expect(places).toEqual(['رف 02', 'رف 2', 'رف 2'])
  })

  it('is the page order while no item has a place', () => {
    const items = [item('AAA-01', { page: 2 }), item('AAA-02', { page: 1 })]
    expect(codes(items.sort(compareByLocation))).toEqual(['AAA-02', 'AAA-01'])
  })
})

describe('the place in the item form', () => {
  it('is left out of an item that has none, so older rules still take it', () => {
    expect('location' in buildItem(draftFromItem(item('AAA-01')))).toBe(false)
  })

  it('refuses one too long for the lists', () => {
    const one = item('AAA-01')
    const check = (location: string) =>
      validateItemDraft({ ...draftFromItem(one), location }, [one], one).errors.location
    expect(check('ر'.repeat(40))).toBeUndefined()
    expect(check('ر'.repeat(41))).toBe(LONG_LOCATION)
  })
})
