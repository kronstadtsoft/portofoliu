import { describe, expect, it } from 'vitest'
import {
  isSplitDecisions,
  isSplitRatios,
  knownSplitsOf,
  splitDecisionsOf,
  splitRatiosOf,
} from '../src/splits'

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

describe('split ratios', () => {
  const at = '2026-06-10T13:30:00.000Z'
  const earlier = '2025-03-10T13:30:00.000Z'

  it('takes only times with ratios above zero', () => {
    expect(isSplitRatios(null)).toBe(true)
    expect(isSplitRatios({ [at]: 10 })).toBe(true)
    for (const wrong of [[], 'x', { [at]: 0 }, { [at]: '10' }, { soon: 10 }]) {
      expect(isSplitRatios(wrong)).toBe(false)
      expect(splitRatiosOf(wrong)).toEqual({})
    }
  })

  it('gives the stored ones and the latest of the market, the oldest first', () => {
    const holding = { symbol: 'NVDA', splitRatios: { [earlier]: 4 } }
    const market = new Map([['NVDA', { at, ratio: 10 }]])
    expect(knownSplitsOf(holding, market)).toEqual([
      { at: earlier, ratio: 4 },
      { at, ratio: 10 },
    ])
    expect(knownSplitsOf(holding, new Map())).toEqual([{ at: earlier, ratio: 4 }])
    expect(knownSplitsOf({ symbol: null, splitRatios: {} }, market)).toEqual([])
  })
})
