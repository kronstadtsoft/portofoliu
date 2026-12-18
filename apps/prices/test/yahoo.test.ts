import { parseYahooChart, yahooChartUrl } from '@portfolio/shared/quotes'
import { describe, expect, it } from 'vitest'
import { expectFailure, expectQuote } from './expect'
import { YAHOO_CHART_FIXTURES } from './fixtures/yahoo'

const NOW = new Date('2026-08-01T01:00:00.000Z')

describe('yahooChartUrl', () => {
  it('encodes futures symbols safely in the chart path', () => {
    expect(yahooChartUrl('GC=F')).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=1mo&events=split',
    )
  })
})

describe('parseYahooChart', () => {
  it('reads a US equity quote straight off meta', () => {
    const quote = expectQuote(parseYahooChart('AAPL', YAHOO_CHART_FIXTURES.aapl, NOW))

    expect(quote).toEqual({
      symbol: 'AAPL',
      price: 308.91,
      currency: 'USD',
      at: '2026-07-31T20:00:01.000Z',
    })
  })

  it('keeps an Amsterdam listing in EUR', () => {
    const quote = expectQuote(parseYahooChart('ASML.AS', YAHOO_CHART_FIXTURES.asmlAs, NOW))

    expect(quote.currency).toBe('EUR')
    expect(quote.price).toBe(1434.2)
    expect(quote.at).toBe('2026-07-31T15:37:14.000Z')
  })

  it('keeps a Bucharest listing in RON', () => {
    const quote = expectQuote(parseYahooChart('TLV.RO', YAHOO_CHART_FIXTURES.tlvRo, NOW))

    expect(quote.currency).toBe('RON')
    expect(quote.price).toBe(36.9)
  })

  it('reads a COMEX future in USD per troy ounce', () => {
    const quote = expectQuote(parseYahooChart('GC=F', YAHOO_CHART_FIXTURES.goldFuture, NOW))

    expect(quote.currency).toBe('USD')
    expect(quote.price).toBe(4098.6)
  })

  it('converts an LSE quote from pence to pounds', () => {
    const quote = expectQuote(parseYahooChart('VOD.L', YAHOO_CHART_FIXTURES.vodL, NOW))

    expect(quote.currency).toBe('GBP')
    expect(quote.price).toBeCloseTo(1.1785, 6)
  })

  it('refuses the bare TLV ECN row, which carries neither price nor currency', () => {
    expect(expectFailure(parseYahooChart('TLV', YAHOO_CHART_FIXTURES.tlvBare, NOW)).kind).toBe(
      'no-price',
    )
  })

  it('reports a chart error as a missing price', () => {
    const payload = {
      chart: {
        result: null,
        error: { code: 'Not Found', description: 'No data found, symbol may be delisted' },
      },
    }

    expect(expectFailure(parseYahooChart('NOPE', payload, NOW))).toEqual({
      kind: 'no-price',
      message: 'No data found, symbol may be delisted',
      status: null,
    })
  })

  it('reports a missing regularMarketPrice rather than inventing one', () => {
    const payload = { chart: { result: [{ meta: { currency: 'USD' } }], error: null } }

    expect(expectFailure(parseYahooChart('AAPL', payload, NOW)).kind).toBe('no-price')
  })

  it('rejects a currency outside the supported vocabulary', () => {
    const payload = {
      chart: {
        result: [{ meta: { currency: 'INR', regularMarketPrice: 10, regularMarketTime: 1 } }],
        error: null,
      },
    }

    expect(expectFailure(parseYahooChart('INFY.NS', payload, NOW)).kind).toBe('unknown-currency')
  })

  it('falls back to the run clock when yahoo omits regularMarketTime', () => {
    const payload = {
      chart: { result: [{ meta: { currency: 'USD', regularMarketPrice: 10 } }], error: null },
    }

    expect(expectQuote(parseYahooChart('AAPL', payload, NOW)).at).toBe(NOW.toISOString())
  })

  it('reports a shape it cannot read as a parse failure', () => {
    expect(expectFailure(parseYahooChart('AAPL', { nope: true }, NOW)).kind).toBe('parse')
  })
})
