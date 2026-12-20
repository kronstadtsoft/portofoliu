import type { NetWorthPrice } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { PriceDoc } from '../src/cmsTypes'
import { withoutSplitJumps } from '../src/splitJumps'

const price = (symbol: string): NetWorthPrice => ({
  symbol,
  price: 120,
  currency: 'USD',
  fetchedAt: '2026-08-03T20:00:00.000Z',
  checkedAt: '2026-08-03T20:05:00.000Z',
  source: 'yahoo',
})

const stored = (symbol: string, fetchedAt: string): PriceDoc => ({
  id: 1,
  symbol,
  price: 1200,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt,
  checkedAt: fetchedAt,
})

const fresh = new Map([
  ['NVDA', price('NVDA')],
  ['AAPL', price('AAPL')],
])

describe('withoutSplitJumps', () => {
  it('keeps a symbol out of the alerts while the figure they compare against predates its split', () => {
    const kept = withoutSplitJumps(
      fresh,
      new Map([['NVDA', '2026-08-03T13:30:00.000Z']]),
      new Map([['NVDA', stored('NVDA', '2026-08-02T20:00:00.000Z')]]),
      new Map([['NVDA', stored('NVDA', '2026-08-03T14:00:00.000Z')]]),
    )

    expect([...kept.keys()]).toEqual(['AAPL'])
  })

  it('lets alerts compare again once both figures are from after the split', () => {
    const kept = withoutSplitJumps(
      fresh,
      new Map([['NVDA', '2026-08-01T13:30:00.000Z']]),
      new Map([['NVDA', stored('NVDA', '2026-08-02T20:00:00.000Z')]]),
      new Map([['NVDA', stored('NVDA', '2026-08-03T14:00:00.000Z')]]),
    )

    expect([...kept.keys()]).toEqual(['NVDA', 'AAPL'])
  })

  it('suppresses a symbol when a tenant cursor predates its split even if global previous is post-split', () => {
    const kept = withoutSplitJumps(
      fresh,
      new Map([['NVDA', '2026-08-03T13:30:00.000Z']]),
      new Map(),
      new Map([['NVDA', stored('NVDA', '2026-08-03T14:00:00.000Z')]]),
      new Map([['NVDA', { price: 1200, currency: 'USD', fetchedAt: '2026-08-02T20:00:00.000Z' }]]),
    )

    expect([...kept.keys()]).toEqual(['AAPL'])
  })
})
