import { describe, expect, it } from 'vitest'
import { type Transaction, tradedPosition } from '../src'

const trade = (
  type: 'buy' | 'sell' | 'dividend',
  quantity: number | null,
  amount: number,
  over: Partial<Transaction> = {},
) => ({ type, quantity, amount, day: '2025-02-14', currency: 'EUR' as const, ...over })

describe('tradedPosition', () => {
  it('leaves what was not sold, at its average cost', () => {
    const last = { day: '2025-05-02' }
    expect(
      tradedPosition([trade('buy', 1, 100), trade('buy', 3, 500), trade('sell', 1, 400, last)]),
    ).toEqual({
      quantity: 3,
      cost: { amount: 450, currency: 'EUR' },
      currency: 'EUR',
      lastDay: '2025-05-02',
    })
  })

  it('leaves nothing of what was sold in parts that add up in decimals', () => {
    const sold = [trade('buy', 0.3, 30), trade('sell', 0.1, 11), trade('sell', 0.2, 22)]
    expect(tradedPosition(sold)?.quantity).toBe(0)
  })

  it('has no cost in two currencies, and no answer without a purchase or the units to sell', () => {
    const dollars = { currency: 'USD' as const }
    expect(tradedPosition([trade('buy', 1, 9), trade('buy', 1, 10, dollars)])?.cost).toBeNull()
    expect(tradedPosition([trade('dividend', null, 3)])).toBeNull()
    expect(tradedPosition([trade('buy', 1, 9), trade('sell', 2, 20)])).toBeNull()
  })
})
