import { describe, expect, it } from 'vitest'
import { effectiveValuation } from '../src/valuation'

describe('effectiveValuation', () => {
  it('prefers the point value per share, the way the CMS hook does', () => {
    expect(
      effectiveValuation({
        intrinsicValue: { valuePerShare: 150, currency: 'EUR' },
        scenarios: [{ name: 'Base', valuePerShare: 200, probabilityPct: 100 }],
      }),
    ).toEqual({ value: 150, basis: 'point' })
  })

  it('falls back to the probability-weighted scenario value', () => {
    expect(
      effectiveValuation({
        scenarios: [
          { name: 'Bear', valuePerShare: 100, probabilityPct: 50 },
          { name: 'Bull', valuePerShare: 200, probabilityPct: 50 },
        ],
      }),
    ).toEqual({ value: 150, basis: 'ev' })
  })

  it('normalises by the probabilities written, not by 100', () => {
    expect(
      effectiveValuation({
        scenarios: [
          { name: 'Bear', valuePerShare: 100, probabilityPct: 25 },
          { name: 'Bull', valuePerShare: 200, probabilityPct: 25 },
        ],
      }),
    ).toEqual({ value: 150, basis: 'ev' })
  })

  it('leaves unvalued scenarios out of the weighting', () => {
    expect(
      effectiveValuation({
        scenarios: [
          { name: 'Base', valuePerShare: 120, probabilityPct: 60 },
          { name: 'Unwritten', valuePerShare: null, probabilityPct: 40 },
        ],
      }),
    ).toEqual({ value: 120, basis: 'ev' })
  })

  it('finds no valuation to stamp when there is neither a value nor a weight', () => {
    expect(effectiveValuation({})).toBeNull()
    expect(effectiveValuation({ intrinsicValue: { currency: 'EUR' }, scenarios: [] })).toBeNull()
    expect(
      effectiveValuation({ scenarios: [{ name: 'Base', valuePerShare: 100, probabilityPct: 0 }] }),
    ).toBeNull()
  })
})
