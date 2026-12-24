import { HOLDING_KINDS, isLiabilityKind } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { CATEGORIES, categorySlices } from '../app/lib/categories'

describe('the category colours', () => {
  it('puts every kind a member can own in exactly one category', () => {
    for (const kind of HOLDING_KINDS.filter((entry) => !isLiabilityKind(entry))) {
      expect(
        CATEGORIES.filter((category) => category.kinds.includes(kind)),
        kind,
      ).toHaveLength(1)
    }
  })

  it('gives each category its own colour, so no two slices can match', () => {
    const tokens = CATEGORIES.map((category) => category.token)

    expect(new Set(tokens).size).toBe(tokens.length)
  })

  it('colours a category the same whatever its rank', () => {
    const small = categorySlices([
      { kind: 'cash', value: 10 },
      { kind: 'stock', value: 1000 },
    ])
    const large = categorySlices([
      { kind: 'cash', value: 5000 },
      { kind: 'stock', value: 1000 },
    ])
    const cashColour = (slices: typeof small) => slices.find((slice) => slice.key === 'cash')?.color

    expect(small.map((slice) => slice.key)).toEqual(['equities', 'cash'])
    expect(large.map((slice) => slice.key)).toEqual(['cash', 'equities'])
    expect(cashColour(small)).toBe(cashColour(large))
  })

  it('folds kinds into their category and leaves debts out', () => {
    const slices = categorySlices([
      { kind: 'stock', value: 100 },
      { kind: 'etf', value: 50 },
      { kind: 'crypto', value: 5 },
      { kind: 'other', value: 5 },
      { kind: 'liability', value: 90_000 },
    ])

    expect(slices.map((slice) => [slice.label, slice.value])).toEqual([
      ['Stocks and funds', 150],
      ['Crypto and other', 10],
    ])
  })
})
