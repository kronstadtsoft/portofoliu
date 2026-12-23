import { buildFxIndex, resolveConversion } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { FRESH, fx, LAST_WEEK, YESTERDAY } from './fakes/networth'

describe('resolveConversion', () => {
  const index = buildFxIndex([fx('USD', 1.25), fx('RON', 5)], 'EUR')

  it('is the identity for the base currency, and claims no rate was used', () => {
    expect(resolveConversion('EUR', 'EUR', index)).toMatchObject({
      factor: 1,
      kind: 'none',
      via: null,
    })
  })

  it('uses a rate as it stands when converting away from the base', () => {
    expect(resolveConversion('EUR', 'USD', index)).toMatchObject({
      kind: 'direct',
      factor: 1.25,
      via: null,
    })
  })

  it('inverts a base-to-quote rate when converting back into the base', () => {
    expect(resolveConversion('USD', 'EUR', index)).toMatchObject({ kind: 'inverse', via: null })
    expect(resolveConversion('USD', 'EUR', index)?.factor).toBeCloseTo(0.8, 10)
  })

  it('triangulates two quote currencies through the base, and names that base', () => {
    expect(resolveConversion('USD', 'RON', index)).toMatchObject({ kind: 'cross', via: 'EUR' })
    expect(resolveConversion('USD', 'RON', index)?.factor).toBeCloseTo(4, 10)
  })

  it('returns nothing when a leg is missing', () => {
    expect(resolveConversion('GBP', 'EUR', index)).toBeUndefined()
  })

  it('triangulates into a base the stored rates are not quoted against', () => {
    const preferringRon = buildFxIndex([fx('USD', 1.25), fx('RON', 5)], 'RON')

    expect(resolveConversion('USD', 'RON', preferringRon)?.factor).toBeCloseTo(4, 10)
  })

  it('dates the factor by the last check of its rate, not by the value date', () => {
    const checked = buildFxIndex([fx('USD', 1.25, LAST_WEEK, FRESH)], 'EUR')

    expect(resolveConversion('USD', 'EUR', checked)?.checkedAt).toBe(FRESH)
  })

  it('dates a cross by the leg checked least recently', () => {
    const mixed = buildFxIndex(
      [fx('USD', 1.25, YESTERDAY, FRESH), fx('RON', 5, YESTERDAY, LAST_WEEK)],
      'EUR',
    )

    expect(resolveConversion('USD', 'RON', mixed)?.checkedAt).toBe(LAST_WEEK)
  })

  it('keeps the most recent rate for a pair', () => {
    const built = buildFxIndex([fx('USD', 1.1, YESTERDAY), fx('USD', 1.25, FRESH)], 'EUR')

    expect(built.rates.get('EUR>USD')?.rate).toBe(1.25)
  })
})
