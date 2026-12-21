import { describe, expect, it } from 'vitest'
import { pickProblem } from '../../../src/domain/issueRequest'

describe('pickProblem', () => {
  it('refuses a stopped item, in Arabic', () => {
    expect(pickProblem({ active: false })).toContain('موقوف')
  })

  it('lets an active item on, whatever its stock', () => {
    expect(pickProblem({ active: true })).toBeNull()
  })
})
