import { describe, expect, it } from 'vitest'
import { isSplitDecisions, splitDecisionsOf } from '../src/splits'

describe('split decisions', () => {
  it('accepts nothing at all, or split times mapped to applied or kept', () => {
    expect(isSplitDecisions(null)).toBe(true)
    expect(isSplitDecisions(undefined)).toBe(true)
    expect(isSplitDecisions({})).toBe(true)
    expect(
      isSplitDecisions({
        '2026-06-10T13:30:00.000Z': 'applied',
        '2024-06-10T13:30:00.000Z': 'kept',
      }),
    ).toBe(true)
  })

  it('refuses any other shape', () => {
    expect(isSplitDecisions([])).toBe(false)
    expect(isSplitDecisions('applied')).toBe(false)
    expect(isSplitDecisions({ yesterday: 'applied' })).toBe(false)
    expect(isSplitDecisions({ '2026-06-10T13:30:00.000Z': 'maybe' })).toBe(false)
  })

  it('reads a stored value as an empty record when it is not one', () => {
    expect(splitDecisionsOf(null)).toEqual({})
    expect(splitDecisionsOf({ x: 'applied' })).toEqual({})
  })
})
