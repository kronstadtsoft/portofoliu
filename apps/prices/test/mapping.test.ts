import { currenciesInPlay, type NetWorthPrice } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { symbolsToPrice, symbolsWatched, toNetWorthHolding, unionSymbols } from '../src/mapping'
import { holdingDoc, researchDoc } from './fakes/cms'

describe('symbolsToPrice', () => {
  it('takes only the price-feed holdings that name a symbol', () => {
    const symbols = symbolsToPrice([
      holdingDoc({ id: 1, symbol: 'ASML.AS' }),
      holdingDoc({ id: 2, symbol: 'AAPL' }),
      holdingDoc({ id: 3, symbol: '  ' }),
      holdingDoc({ id: 4, valuation: 'manual', symbol: 'GOLD' }),
    ])

    expect(symbols).toEqual(['AAPL', 'ASML.AS'])
  })
})

describe('symbolsWatched', () => {
  it('takes the trimmed quote symbol off every watched note, once each', () => {
    const symbols = symbolsWatched([
      researchDoc({ id: 1, quoteSymbol: 'SNN.RO' }),
      researchDoc({ id: 2, quoteSymbol: 'AAPL' }),
      researchDoc({ id: 3, quoteSymbol: 'AAPL' }),
      researchDoc({ id: 4, quoteSymbol: '   ' }),
    ])

    expect(symbols).toEqual(['AAPL', 'SNN.RO'])
  })
})

describe('unionSymbols', () => {
  it('fetches a symbol that is both held and watched exactly once', () => {
    const held = symbolsToPrice([
      holdingDoc({ id: 1, symbol: 'AAPL' }),
      holdingDoc({ id: 2, symbol: 'ASML.AS' }),
    ])
    const watched = symbolsWatched([
      researchDoc({ id: 1, quoteSymbol: 'AAPL' }),
      researchDoc({ id: 2, quoteSymbol: 'SNN.RO' }),
    ])

    expect(unionSymbols(held, watched)).toEqual(['AAPL', 'ASML.AS', 'SNN.RO'])
  })

  it('is just the holdings when nothing is watched', () => {
    expect(unionSymbols(symbolsToPrice([holdingDoc({ symbol: 'AAPL' })]), [])).toEqual(['AAPL'])
  })

  it('prices a watched symbol nothing in the ledger holds', () => {
    expect(unionSymbols([], symbolsWatched([researchDoc({ quoteSymbol: 'SNN.RO' })]))).toEqual([
      'SNN.RO',
    ])
  })
})

describe('currenciesInPlay', () => {
  const priceOf = (symbol: string, currency: NetWorthPrice['currency']): NetWorthPrice => ({
    symbol,
    price: 10,
    currency,
    fetchedAt: '2026-08-01T00:00:00.000Z',
    checkedAt: '2026-08-01T00:00:00.000Z',
    source: 'yahoo',
  })

  it('ignores the currency of a price only a research note watches', () => {
    const held = symbolsToPrice([holdingDoc({ symbol: 'ASML.AS' })])

    expect(
      currenciesInPlay(
        [priceOf('ASML.AS', 'EUR'), priceOf('SNN.RO', 'RON')],
        [toNetWorthHolding(holdingDoc({ symbol: 'ASML.AS' }))],
        'EUR',
        new Set(held),
      ),
    ).toEqual([])
  })

  it('still asks for the currency a held position is priced in', () => {
    const held = symbolsToPrice([holdingDoc({ symbol: 'VOD.L' })])

    expect(
      currenciesInPlay(
        [priceOf('VOD.L', 'GBP')],
        [toNetWorthHolding(holdingDoc({ symbol: 'VOD.L' }))],
        'EUR',
        new Set(held),
      ),
    ).toEqual(['GBP'])
  })
})
