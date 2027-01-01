import { describe, expect, it } from 'vitest'
import { CATEGORY_KINDS, distanceFromTargets, HOLDING_KINDS, readTargets } from '../src'

describe('allocation targets', () => {
  it('puts every kind of asset in one category, and no debt', () => {
    const grouped = Object.values(CATEGORY_KINDS).flat()
    const assets = HOLDING_KINDS.filter((kind) => kind !== 'liability')
    expect(grouped).toHaveLength(assets.length)
    expect(new Set(grouped)).toEqual(new Set(assets))
  })

  it('reads targets that add up to the whole', () => {
    expect(readTargets({ equities: 60, bonds: 40 })).toEqual({ equities: 60, bonds: 40 })
    expect(readTargets({ equities: 33.33, bonds: 33.33, gold: 33.33 })).not.toBeNull()
  })

  it('reads anything else as no targets', () => {
    for (const value of [
      null,
      undefined,
      [],
      {},
      { equities: 60 },
      { equities: 60, bonds: 41 },
      { equities: 100, bonds: 0 },
      { equities: 140, bonds: -40 },
      { equities: '100' },
      { liability: 100 },
      { toString: 100 },
    ]) {
      expect(readTargets(value), JSON.stringify(value)).toBeNull()
    }
  })

  it('measures each category in points and in money, and leaves debts out', () => {
    expect(
      distanceFromTargets(
        [
          { kind: 'stock', value: 500 },
          { kind: 'etf', value: 250 },
          { kind: 'crypto', value: 50 },
          { kind: 'cash', value: 200 },
          { kind: 'liability', value: 9000 },
        ],
        { equities: 60, bonds: 30, cash: 10 },
      ),
    ).toEqual([
      { key: 'equities', value: 750, share: 75, target: 60, points: 15, amount: 150 },
      { key: 'bonds', value: 0, share: 0, target: 30, points: -30, amount: -300 },
      { key: 'cash', value: 200, share: 20, target: 10, points: 10, amount: 100 },
      { key: 'crypto', value: 50, share: 5, target: 0, points: 5, amount: 50 },
    ])
  })

  it('has no distance while nothing owned has a value', () => {
    expect(distanceFromTargets([{ kind: 'liability', value: 10 }], { cash: 100 })).toBeNull()
  })
})
